import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ClientMessage, ServerMessage } from '@termlink/protocol';
import { TermLinkServer, isAllowedOrigin } from '../packages/cli/src/server.js';

function createWsHelper(url: string, headers?: Record<string, string>) {
  const ws = new WebSocket(url, { headers });
  const queue: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString('utf8')) as ServerMessage;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
    } else {
      queue.push(parsed);
    }
  });

  const openPromise = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  const nextMessage = (timeoutMs = 8000): Promise<ServerMessage> => {
    const existing = queue.shift();
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
      waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
  };

  const waitForType = async <T extends ServerMessage['type']>(
    type: T,
    timeoutMs = 10_000
  ): Promise<Extract<ServerMessage, { type: T }>> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const msg = await nextMessage(Math.max(100, deadline - Date.now()));
      if (msg.type === type) {
        return msg as Extract<ServerMessage, { type: T }>;
      }
    }
    throw new Error(`Timed out waiting for message type: ${type}`);
  };

  const send = (msg: ClientMessage) => {
    ws.send(JSON.stringify(msg));
  };

  return { ws, openPromise, nextMessage, waitForType, send };
}

describe('TermLinkServer — end-to-end bridge integration', () => {
  let tmpDir: string;
  let server: TermLinkServer;
  let port: number;
  const TOKEN = 'tl_test_secret_token_1234567890';

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'termlink-test-'));
    server = new TermLinkServer({
      port: 0,
      token: TOKEN,
      cwd: tmpDir,
      mode: 'full-auto'
    });
    port = await server.start();
  });

  afterEach(async () => {
    await server.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('validates Origin headers strictly to prevent Cross-Site WebSocket Hijacking', async () => {
    expect(isAllowedOrigin('chrome-extension://abcdefghijklmnop', port)).toBe(true);
    expect(isAllowedOrigin(`http://127.0.0.1:${port}`, port)).toBe(true);
    expect(isAllowedOrigin('https://evil.example.com', port)).toBe(false);

    await expect(
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
          headers: { origin: 'https://evil.example.com' }
        });
        ws.once('open', () => {
          ws.close();
          resolve();
        });
        ws.once('error', (err) => reject(err));
      })
    ).rejects.toThrow(/403/);
  });

  it('rejects invalid pairing tokens and accepts valid tokens', async () => {
    const bad = createWsHelper(`ws://127.0.0.1:${port}`, {
      origin: 'chrome-extension://testext'
    });
    await bad.openPromise;
    bad.send({ type: 'auth', token: 'tl_wrong_token' });
    const errMsg = await bad.waitForType('auth:error');
    expect(errMsg.message).toContain('Invalid');
    bad.ws.close();

    const good = createWsHelper(`ws://127.0.0.1:${port}`, {
      origin: 'chrome-extension://testext'
    });
    await good.openPromise;
    good.send({ type: 'auth', token: TOKEN, clientName: 'Vitest Client' });
    const okMsg = await good.waitForType('auth:ok');
    expect(okMsg.host.workspaceRoot).toBe(tmpDir);
    expect(okMsg.sessions).toHaveLength(1);
    good.ws.close();
  });

  it('executes commands, streams output, and persists stateful cwd across commands', async () => {
    const client = createWsHelper(`ws://127.0.0.1:${port}`);
    await client.openPromise;
    client.send({ type: 'auth', token: TOKEN });
    await client.waitForType('auth:ok');

    // Step 1: create subdir and cd into it
    const mkdirCmd =
      process.platform === 'win32'
        ? 'New-Item -ItemType Directory -Path sub -Force | Out-Null; Set-Location sub; Write-Output "moved-ok"'
        : 'mkdir -p sub && cd sub && echo "moved-ok"';

    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'r_cd',
        sessionId: 'default',
        action: { kind: 'run', command: mkdirCmd }
      }
    });

    const res1 = await client.waitForType('exec:complete');
    expect(res1.result.status).toBe('success');
    expect(res1.result.exitCode).toBe(0);
    expect(res1.result.combinedOutput).toContain('moved-ok');
    expect(path.basename(res1.result.cwd)).toBe('sub');

    // Step 2: verify next command automatically runs inside `sub`
    const pwdCmd = process.platform === 'win32' ? '(Get-Location).Path' : 'pwd';
    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'r_pwd',
        sessionId: 'default',
        action: { kind: 'run', command: pwdCmd }
      }
    });

    const res2 = await client.waitForType('exec:complete');
    expect(res2.result.status).toBe('success');
    expect(res2.result.combinedOutput.trim()).toMatch(/sub$/);

    client.ws.close();
  });

  it('supports write & read file primitives and enforces workspace boundary', async () => {
    const client = createWsHelper(`ws://127.0.0.1:${port}`);
    await client.openPromise;
    client.send({ type: 'auth', token: TOKEN });
    await client.waitForType('auth:ok');

    // Write file inside workspace
    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'w1',
        sessionId: 'default',
        action: { kind: 'write', path: 'src/demo.txt', content: 'alpha\nbeta\ngamma' }
      }
    });
    const wRes = await client.waitForType('exec:complete');
    expect(wRes.result.status).toBe('success');
    expect(fs.readFileSync(path.join(tmpDir, 'src/demo.txt'), 'utf8')).toBe('alpha\nbeta\ngamma');

    // Read file with line range
    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'rd1',
        sessionId: 'default',
        action: { kind: 'read', path: 'src/demo.txt', startLine: 2, endLine: 3 }
      }
    });
    const rRes = await client.waitForType('exec:complete');
    expect(rRes.result.status).toBe('success');
    expect(rRes.result.combinedOutput).toContain('2 | beta');
    expect(rRes.result.combinedOutput).toContain('3 | gamma');
    expect(rRes.result.combinedOutput).not.toContain('1 | alpha');

    // Attempt path traversal outside workspace root -> must be blocked
    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'rd_escape',
        sessionId: 'default',
        action: { kind: 'read', path: '../../etc/passwd' }
      }
    });
    const escRes = await client.waitForType('exec:complete');
    expect(escRes.result.status).toBe('error');
    expect(escRes.result.combinedOutput).toContain('outside workspace root');

    client.ws.close();
  });

  it('queues pending approvals in ask mode and executes upon approval', async () => {
    const client = createWsHelper(`ws://127.0.0.1:${port}`);
    await client.openPromise;
    client.send({ type: 'auth', token: TOKEN });
    await client.waitForType('auth:ok');

    client.send({ type: 'mode:set', mode: 'ask' });
    await client.waitForType('state:update');

    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'ask_1',
        sessionId: 'default',
        action: { kind: 'run', command: 'echo approved-hello' }
      }
    });

    const pendingMsg = await client.waitForType('exec:pending');
    expect(pendingMsg.approval.requestId).toBe('ask_1');

    client.send({ type: 'exec:approve', requestId: 'ask_1' });
    const done = await client.waitForType('exec:complete');
    expect(done.result.status).toBe('success');
    expect(done.result.combinedOutput).toContain('approved-hello');

    client.ws.close();
  });

  it('collects workspace context snapshot and kills long-running commands cleanly', async () => {
    fs.writeFileSync(path.join(tmpDir, 'index.ts'), 'export const x = 1;\n');

    const client = createWsHelper(`ws://127.0.0.1:${port}`);
    await client.openPromise;
    client.send({ type: 'auth', token: TOKEN });
    await client.waitForType('auth:ok');

    client.send({ type: 'context:collect', sessionId: 'default' });
    const ctx = await client.waitForType('context:result');
    expect(ctx.snapshot.tree).toContain('index.ts');
    expect(ctx.snapshot.formattedForAI).toContain('[TermLink Workspace Context]');

    // Start a long sleep and kill it
    const sleepCmd = process.platform === 'win32' ? 'Start-Sleep -Seconds 30' : 'sleep 30';
    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'kill_me',
        sessionId: 'default',
        action: { kind: 'run', command: sleepCmd }
      }
    });
    await client.waitForType('exec:started');
    client.send({ type: 'exec:kill', requestId: 'kill_me' });
    const killedRes = await client.waitForType('exec:complete');
    expect(killedRes.result.status).toBe('killed');

    client.ws.close();
  });

  it('applies surgical patches atomically, supports 1-click undo checkpoints, and manages multiple sessions', async () => {
    const targetFile = path.join(tmpDir, 'app.ts');
    fs.writeFileSync(targetFile, 'export const port = 3000;\nexport const debug = false;\n', 'utf8');

    const client = createWsHelper(`ws://127.0.0.1:${port}`);
    await client.openPromise;
    client.send({ type: 'auth', token: TOKEN });
    await client.waitForType('auth:ok');

    // 1. Patch existing file
    client.send({
      type: 'exec:request',
      payload: {
        requestId: 'p1',
        sessionId: 'default',
        action: {
          kind: 'patch',
          path: 'app.ts',
          hunks: [{ search: 'export const port = 3000;', replace: 'export const port = 8080;' }],
          rawPatch: ''
        }
      }
    });
    const pRes = await client.waitForType('exec:complete');
    expect(pRes.result.status).toBe('success');
    expect(fs.readFileSync(targetFile, 'utf8')).toContain('port = 8080');

    // 2. Undo the patch -> original content restored!
    client.send({ type: 'undo:last' });
    const undoRes = await client.waitForType('undo:result');
    expect(undoRes.outcome.ok).toBe(true);
    expect(fs.readFileSync(targetFile, 'utf8')).toContain('port = 3000');

    // 3. Create & delete a second terminal session tab
    client.send({ type: 'session:create', name: 'dev-server' });
    const createdState = await client.waitForType('state:update');
    const devSess = createdState.sessions.find((s) => s.name === 'dev-server');
    expect(devSess).toBeDefined();

    client.send({ type: 'session:delete', sessionId: devSess!.id });
    const deletedState = await client.waitForType('state:update');
    expect(deletedState.sessions.some((s) => s.id === devSess!.id)).toBe(false);

    client.ws.close();
  });

  it('auto-fallbacks to the next free port when default port is occupied and redacts secrets', async () => {
    // Attempt starting a second server targeting the already-occupied `port` with allowPortFallback
    const second = new TermLinkServer({
      port,
      allowPortFallback: true,
      token: TOKEN,
      cwd: tmpDir,
      mode: 'full-auto'
    });
    const secondPort = await second.start();
    try {
      expect(secondPort).toBeGreaterThan(port);

      const client = createWsHelper(`ws://127.0.0.1:${secondPort}`);
      await client.openPromise;
      client.send({ type: 'auth', token: TOKEN });
      await client.waitForType('auth:ok');

      const leakCmd =
        process.platform === 'win32'
          ? 'Write-Output "TOKEN=ghp_1234567890abcdefghijklmnopQRSTUV"'
          : 'echo "TOKEN=ghp_1234567890abcdefghijklmnopQRSTUV"';

      client.send({
        type: 'exec:request',
        payload: {
          requestId: 'sec_1',
          sessionId: 'default',
          action: { kind: 'run', command: leakCmd }
        }
      });

      const done = await client.waitForType('exec:complete');
      expect(done.result.redactedCount).toBeGreaterThan(0);
      expect(done.result.aiFormatted).not.toContain('ghp_1234567890');
      expect(done.result.aiFormatted).toContain('[REDACTED_GITHUB_TOKEN]');
      client.ws.close();
    } finally {
      await second.stop();
    }
  });
});
