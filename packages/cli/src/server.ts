import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import { WebSocket, WebSocketServer } from 'ws';
import {
  PROTOCOL_VERSION,
  assessActionSafety,
  formatResultForAI,
  shouldAutoApprove,
  type ClientMessage,
  type ExecutionMode,
  type ExecutionRequest,
  type ExecutionResult,
  type HostInfo,
  type PendingApproval,
  type ServerMessage,
  type SessionInfo,
  type TermLinkAction
} from '@termlink/protocol';
import { renderDashboardHtml } from './dashboard-html.js';
import {
  collectContextSnapshot,
  executePatchAction,
  executeReadAction,
  executeWriteAction,
  restoreFileCheckpoint,
  type FileCheckpoint
} from './file-ops.js';
import { detectDefaultShell, runManagedCommand, type RunningProcessHandle } from './shell-engine.js';

export interface TermLinkServerOptions {
  port: number;
  allowPortFallback?: boolean;
  token: string;
  cwd: string;
  mode: ExecutionMode;
  shell?: string;
  allowOutsideCwd?: boolean;
  redactSecrets?: boolean;
  onLog?: (event: string) => void;
}

interface InternalSession {
  id: string;
  name: string;
  cwd: string;
  shell: string;
  runningRequestId: string | null;
  createdAt: number;
}

interface PendingRecord {
  approval: PendingApproval;
  request: ExecutionRequest;
}

const MAX_HISTORY = 100;

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates the WebSocket Origin header to prevent Cross-Site WebSocket Hijacking (CSWSH)
 * from arbitrary malicious web pages targeting localhost.
 */
export function isAllowedOrigin(origin: string | undefined, port: number): boolean {
  // Non-browser clients (Node CLI / Vitest / native apps) omit Origin
  if (!origin) return true;

  if (origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://')) {
    return true;
  }

  const allowedLocal = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`
  ]);
  return allowedLocal.has(origin);
}

export class TermLinkServer {
  private httpServer: http.Server;
  private wss: WebSocketServer;
  private authedClients = new Set<WebSocket>();
  private sessions = new Map<string, InternalSession>();
  private pending = new Map<string, PendingRecord>();
  private runningProcesses = new Map<string, RunningProcessHandle>();
  private sessionQueues = new Map<string, Promise<void>>();
  private history: ExecutionResult[] = [];
  private undoStack: FileCheckpoint[] = [];

  private readonly token: string;
  private readonly workspaceRoot: string;
  private readonly shell: string;
  private readonly allowOutsideCwd: boolean;
  private readonly redactSecretsEnabled: boolean;
  private readonly allowPortFallback: boolean;
  private readonly onLog?: (event: string) => void;
  private mode: ExecutionMode;
  private boundPort: number;

  constructor(options: TermLinkServerOptions) {
    this.token = options.token;
    this.workspaceRoot = options.cwd;
    this.mode = options.mode;
    this.shell = detectDefaultShell(options.shell);
    this.allowOutsideCwd = Boolean(options.allowOutsideCwd);
    this.redactSecretsEnabled = options.redactSecrets !== false;
    this.allowPortFallback = Boolean(options.allowPortFallback);
    this.boundPort = options.port;
    this.onLog = options.onLog;

    this.sessions.set('default', {
      id: 'default',
      name: 'main',
      cwd: this.workspaceRoot,
      shell: this.shell,
      runningRequestId: null,
      createdAt: Date.now()
    });

    this.httpServer = http.createServer((req, res) => this.handleHttp(req, res));
    this.wss = new WebSocketServer({ noServer: true });

    this.httpServer.on('upgrade', (req, socket, head) => {
      const origin = req.headers.origin;
      if (!isAllowedOrigin(origin, this.boundPort)) {
        this.log(`Blocked WebSocket upgrade from untrusted origin: ${origin}`);
        socket.write('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\n\r\nForbidden origin');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws) => this.handleWsConnection(ws));
  }

  get port(): number {
    return this.boundPort;
  }

  get pairingUrl(): string {
    return `http://127.0.0.1:${this.boundPort}/pair#token=${encodeURIComponent(this.token)}`;
  }

  get dashboardUrl(): string {
    return `http://127.0.0.1:${this.boundPort}/`;
  }

  async start(): Promise<number> {
    const maxAttempts = this.allowPortFallback && this.boundPort > 0 ? 11 : 1;
    const basePort = this.boundPort;

    for (let offset = 0; offset < maxAttempts; offset++) {
      const candidatePort = basePort === 0 ? 0 : basePort + offset;
      try {
        const bound = await new Promise<number>((resolve, reject) => {
          const onErr = (err: NodeJS.ErrnoException) => {
            this.httpServer.removeListener('listening', onListening);
            reject(err);
          };
          const onListening = () => {
            this.httpServer.removeListener('error', onErr);
            const addr = this.httpServer.address();
            resolve(addr && typeof addr === 'object' ? addr.port : candidatePort);
          };
          this.httpServer.once('error', onErr);
          this.httpServer.once('listening', onListening);
          this.httpServer.listen(candidatePort, '127.0.0.1');
        });
        this.boundPort = bound;
        if (offset > 0) {
          this.log(`Port ${basePort} was busy — bound cleanly to 127.0.0.1:${bound}`);
        }
        return this.boundPort;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'EADDRINUSE' && offset < maxAttempts - 1) {
          continue;
        }
        throw err;
      }
    }

    throw new Error(`Unable to bind TermLink on 127.0.0.1:${basePort}-${basePort + maxAttempts - 1}`);
  }

  async stop(): Promise<void> {
    for (const handle of this.runningProcesses.values()) {
      handle.kill();
    }
    this.runningProcesses.clear();

    for (const ws of this.authedClients) {
      ws.close(1001, 'Server shutting down');
    }
    this.authedClients.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => {
        this.httpServer.close(() => resolve());
      });
    });
  }

  getHostInfo(): HostInfo {
    const latestUndo = this.undoStack[this.undoStack.length - 1];
    return {
      version: PROTOCOL_VERSION,
      platform: process.platform,
      arch: process.arch,
      shell: this.shell,
      workspaceRoot: this.workspaceRoot,
      allowOutsideCwd: this.allowOutsideCwd,
      mode: this.mode,
      hostname: os.hostname(),
      port: this.boundPort,
      redactSecrets: this.redactSecretsEnabled,
      undoCount: this.undoStack.length,
      lastUndoSummary: latestUndo ? `${latestUndo.actionKind} ${latestUndo.path}` : null
    };
  }

  private getSessionList(): SessionInfo[] {
    return Array.from(this.sessions.values()).map((s) => ({ ...s }));
  }

  private getPendingList(): PendingApproval[] {
    return Array.from(this.pending.values()).map((p) => p.approval);
  }

  private log(msg: string): void {
    this.onLog?.(msg);
  }

  private handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.boundPort}`);

    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'termlink', version: PROTOCOL_VERSION }));
      return;
    }

    if (url.pathname === '/' || url.pathname === '/pair') {
      const html = renderDashboardHtml(this.boundPort, url.pathname === '/pair');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }

  private handleWsConnection(ws: WebSocket): void {
    let authenticated = false;
    let clientName = 'Unknown Client';

    // Require auth within 5 seconds
    const authTimeout = setTimeout(() => {
      if (!authenticated) {
        this.sendTo(ws, { type: 'auth:error', message: 'Authentication timed out' });
        ws.close(4001, 'Auth timeout');
      }
    }, 5000);

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString('utf8')) as ClientMessage;
      } catch {
        this.sendTo(ws, { type: 'error', message: 'Invalid JSON payload' });
        return;
      }

      if (!authenticated) {
        if (msg.type !== 'auth' || typeof msg.token !== 'string') {
          this.sendTo(ws, { type: 'auth:error', message: 'First message must be auth' });
          ws.close(4002, 'Unauthenticated');
          return;
        }
        if (!timingSafeEqualStr(msg.token, this.token)) {
          this.log(`Rejected invalid token from ${msg.clientName ?? 'client'}`);
          this.sendTo(ws, { type: 'auth:error', message: 'Invalid pairing token' });
          ws.close(4003, 'Invalid token');
          return;
        }
        authenticated = true;
        clearTimeout(authTimeout);
        clientName = msg.clientName ?? 'Browser Extension';
        this.authedClients.add(ws);
        this.log(`Client connected: ${clientName}`);

        this.sendTo(ws, {
          type: 'auth:ok',
          host: this.getHostInfo(),
          sessions: this.getSessionList(),
          pending: this.getPendingList(),
          history: this.history
        });
        return;
      }

      void this.handleClientMessage(ws, msg);
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (authenticated) {
        this.authedClients.delete(ws);
        this.log(`Client disconnected: ${clientName}`);
      }
    });
  }

  private async handleClientMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case 'ping': {
        this.sendTo(ws, { type: 'pong', ts: msg.ts });
        return;
      }

      case 'state:sync': {
        this.sendTo(ws, {
          type: 'state:update',
          host: this.getHostInfo(),
          sessions: this.getSessionList(),
          pending: this.getPendingList()
        });
        return;
      }

      case 'mode:set': {
        if (msg.mode === 'ask' || msg.mode === 'safe-auto' || msg.mode === 'full-auto') {
          this.mode = msg.mode;
          this.log(`Execution mode changed to: ${this.mode}`);
          this.broadcastState();
        }
        return;
      }

      case 'session:create': {
        const id = `sess_${crypto.randomBytes(4).toString('hex')}`;
        const session: InternalSession = {
          id,
          name: msg.name?.trim() || `session-${this.sessions.size + 1}`,
          cwd: msg.cwd || this.workspaceRoot,
          shell: this.shell,
          runningRequestId: null,
          createdAt: Date.now()
        };
        this.sessions.set(id, session);
        this.broadcastState();
        return;
      }

      case 'session:delete': {
        if (msg.sessionId === 'default') return;
        const session = this.sessions.get(msg.sessionId);
        if (session) {
          if (session.runningRequestId) {
            this.runningProcesses.get(session.runningRequestId)?.kill();
          }
          this.sessions.delete(msg.sessionId);
          this.broadcastState();
        }
        return;
      }

      case 'session:reset': {
        const session = this.sessions.get(msg.sessionId);
        if (session) {
          session.cwd = this.workspaceRoot;
          this.broadcastState();
        }
        return;
      }

      case 'undo:last': {
        const cp = this.undoStack.pop();
        if (!cp) {
          this.sendTo(ws, {
            type: 'undo:result',
            outcome: { ok: false, message: 'Nothing to undo.', undoCount: 0 }
          });
          return;
        }
        const restored = restoreFileCheckpoint(cp);
        this.log(`Undo: ${restored.message}`);
        this.broadcastState();
        this.broadcast({
          type: 'undo:result',
          outcome: {
            ok: restored.ok,
            message: restored.message,
            restoredPath: cp.path,
            undoCount: this.undoStack.length
          }
        });
        return;
      }

      case 'context:collect': {
        const session = this.sessions.get(msg.sessionId ?? 'default') ?? this.sessions.get('default')!;
        const snapshot = await collectContextSnapshot(session.cwd);
        this.sendTo(ws, { type: 'context:result', snapshot });
        return;
      }

      case 'exec:request': {
        await this.handleExecRequest(msg.payload);
        return;
      }

      case 'exec:approve': {
        const record = this.pending.get(msg.requestId);
        if (!record) return;
        this.pending.delete(msg.requestId);
        const actionToRun = msg.editedAction ?? record.request.action;
        this.broadcastState();
        await this.executeAction({ ...record.request, action: actionToRun });
        return;
      }

      case 'exec:reject': {
        const record = this.pending.get(msg.requestId);
        if (!record) return;
        this.pending.delete(msg.requestId);
        this.broadcastState();

        const session = this.sessions.get(record.request.sessionId) ?? this.sessions.get('default')!;
        const rejectMsg = msg.reason || 'Rejected by user';
        const baseResult: Omit<ExecutionResult, 'aiFormatted' | 'truncated'> = {
          requestId: record.request.requestId,
          sessionId: session.id,
          blockId: record.request.blockId,
          action: record.request.action,
          status: 'rejected',
          exitCode: null,
          stdout: '',
          stderr: rejectMsg,
          combinedOutput: rejectMsg,
          cwd: session.cwd,
          durationMs: 0,
          timestamp: Date.now()
        };
        const formatted = formatResultForAI(baseResult);
        const fullResult: ExecutionResult = {
          ...baseResult,
          aiFormatted: formatted.formatted,
          truncated: formatted.truncated
        };
        this.pushHistory(fullResult);
        this.broadcast({ type: 'exec:complete', result: fullResult });
        return;
      }

      case 'exec:kill': {
        const handle = this.runningProcesses.get(msg.requestId);
        if (handle) {
          this.log(`Killing running process: ${msg.requestId}`);
          handle.kill();
        }
        return;
      }
    }
  }

  private async handleExecRequest(request: ExecutionRequest): Promise<void> {
    const session = this.sessions.get(request.sessionId) ?? this.sessions.get('default')!;
    const assessment = assessActionSafety(request.action);
    const autoApprove = !request.forceManual && shouldAutoApprove(request.action, this.mode);

    if (!autoApprove) {
      const approval: PendingApproval = {
        requestId: request.requestId,
        sessionId: session.id,
        blockId: request.blockId,
        sourceUrl: request.sourceUrl,
        action: request.action,
        safety: assessment.level,
        reason: assessment.reason,
        cwd: session.cwd,
        createdAt: Date.now()
      };
      this.pending.set(request.requestId, { approval, request: { ...request, sessionId: session.id } });
      this.log(`Pending approval [${assessment.level}]: ${this.summarizeAction(request.action)}`);
      this.broadcast({ type: 'exec:pending', approval });
      this.broadcastState();
      return;
    }

    await this.executeAction({ ...request, sessionId: session.id });
  }

  /**
   * Serializes commands per session (FIFO) so stateful `cwd` transitions never race,
   * while independent terminal tabs execute concurrently.
   */
  private executeAction(request: ExecutionRequest): Promise<void> {
    const sessionKey = this.sessions.has(request.sessionId) ? request.sessionId : 'default';
    const prev = this.sessionQueues.get(sessionKey) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(() => this.runActionImmediate({ ...request, sessionId: sessionKey }));
    this.sessionQueues.set(sessionKey, next);
    return next;
  }

  private async runActionImmediate(request: ExecutionRequest): Promise<void> {
    const session = this.sessions.get(request.sessionId) ?? this.sessions.get('default')!;
    const timestamp = Date.now();

    session.runningRequestId = request.requestId;
    this.broadcast({
      type: 'exec:started',
      requestId: request.requestId,
      sessionId: session.id,
      blockId: request.blockId,
      action: request.action,
      cwd: session.cwd,
      timestamp
    });
    this.broadcastState();

    this.log(`Executing [${session.name}]: ${this.summarizeAction(request.action)}`);

    if (request.action.kind === 'read' || request.action.kind === 'write' || request.action.kind === 'patch') {
      const outcome =
        request.action.kind === 'read'
          ? executeReadAction(request.action, session.cwd, this.workspaceRoot, this.allowOutsideCwd)
          : request.action.kind === 'patch'
            ? executePatchAction(request.action, session.cwd, this.workspaceRoot, this.allowOutsideCwd)
            : executeWriteAction(request.action, session.cwd, this.workspaceRoot, this.allowOutsideCwd);

      if (outcome.status === 'success' && outcome.checkpoint) {
        this.undoStack.push(outcome.checkpoint);
        if (this.undoStack.length > 50) {
          this.undoStack.shift();
        }
      }

      session.runningRequestId = null;

      const baseResult: Omit<ExecutionResult, 'aiFormatted' | 'truncated'> = {
        requestId: request.requestId,
        sessionId: session.id,
        blockId: request.blockId,
        action: request.action,
        status: outcome.status,
        exitCode: outcome.status === 'success' ? 0 : 1,
        stdout: outcome.status === 'success' ? outcome.output : '',
        stderr: outcome.status === 'error' ? outcome.output : '',
        combinedOutput: outcome.output,
        cwd: session.cwd,
        durationMs: outcome.durationMs,
        timestamp
      };
      const formatted = formatResultForAI(baseResult, { redactSecrets: this.redactSecretsEnabled });
      const fullResult: ExecutionResult = {
        ...baseResult,
        aiFormatted: formatted.formatted,
        truncated: formatted.truncated,
        redactedCount: formatted.redactedCount
      };
      this.pushHistory(fullResult);
      this.broadcast({ type: 'exec:complete', result: fullResult });
      this.broadcastState();
      return;
    }

    // 32ms Chunk Coalescing Buffer (~30fps max broadcast rate to prevent UI/SW flooding)
    let pendingStdout = '';
    let pendingStderr = '';
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const flushChunks = () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (pendingStdout) {
        this.broadcast({
          type: 'exec:chunk',
          requestId: request.requestId,
          sessionId: session.id,
          stream: 'stdout',
          data: pendingStdout
        });
        pendingStdout = '';
      }
      if (pendingStderr) {
        this.broadcast({
          type: 'exec:chunk',
          requestId: request.requestId,
          sessionId: session.id,
          stream: 'stderr',
          data: pendingStderr
        });
        pendingStderr = '';
      }
    };

    const scheduleFlush = () => {
      if (!flushTimer) {
        flushTimer = setTimeout(flushChunks, 32);
      }
    };

    // Shell command execution with live streaming + stateful CWD persistence
    const handle = runManagedCommand({
      command: request.action.command,
      cwd: session.cwd,
      shell: session.shell,
      timeoutMs: request.timeoutMs,
      onStdout: (data) => {
        pendingStdout += data;
        scheduleFlush();
      },
      onStderr: (data) => {
        pendingStderr += data;
        scheduleFlush();
      }
    });

    this.runningProcesses.set(request.requestId, handle);
    const outcome = await handle.promise;
    flushChunks();
    this.runningProcesses.delete(request.requestId);

    session.cwd = outcome.finalCwd;
    session.runningRequestId = null;

    const status: ExecutionResult['status'] = outcome.timedOut
      ? 'timeout'
      : outcome.killed
        ? 'killed'
        : outcome.exitCode === 0
          ? 'success'
          : 'error';

    const baseResult: Omit<ExecutionResult, 'aiFormatted' | 'truncated'> = {
      requestId: request.requestId,
      sessionId: session.id,
      blockId: request.blockId,
      action: request.action,
      status,
      exitCode: outcome.exitCode,
      stdout: outcome.stdout,
      stderr: outcome.stderr,
      combinedOutput: outcome.combinedOutput,
      cwd: session.cwd,
      durationMs: outcome.durationMs,
      timestamp
    };

    const formatted = formatResultForAI(baseResult, { redactSecrets: this.redactSecretsEnabled });
    const fullResult: ExecutionResult = {
      ...baseResult,
      aiFormatted: formatted.formatted,
      truncated: formatted.truncated,
      redactedCount: formatted.redactedCount
    };

    const redactLog = formatted.redactedCount > 0 ? `, redacted=${formatted.redactedCount}` : '';
    this.log(`Finished [${status}, exit=${outcome.exitCode ?? 'null'}, ${outcome.durationMs}ms${redactLog}]`);
    this.pushHistory(fullResult);
    this.broadcast({ type: 'exec:complete', result: fullResult });
    this.broadcastState();
  }

  private summarizeAction(action: TermLinkAction): string {
    if (action.kind === 'run') {
      const singleLine = action.command.replace(/\s+/g, ' ').trim();
      return `$ ${singleLine.length > 90 ? singleLine.slice(0, 87) + '...' : singleLine}`;
    }
    if (action.kind === 'read') return `read ${action.path}`;
    if (action.kind === 'patch') return `patch ${action.path} (${action.hunks.length} hunks)`;
    return `write ${action.path}`;
  }

  private pushHistory(result: ExecutionResult): void {
    this.history.push(result);
    if (this.history.length > MAX_HISTORY) {
      this.history.splice(0, this.history.length - MAX_HISTORY);
    }
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: ServerMessage): void {
    const encoded = JSON.stringify(msg);
    for (const ws of this.authedClients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(encoded);
      }
    }
  }

  private broadcastState(): void {
    this.broadcast({
      type: 'state:update',
      host: this.getHostInfo(),
      sessions: this.getSessionList(),
      pending: this.getPendingList()
    });
  }
}
