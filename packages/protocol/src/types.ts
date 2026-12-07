export type ExecutionMode = 'ask' | 'safe-auto' | 'full-auto';

export type SafetyLevel = 'read-only' | 'mutating' | 'destructive';

export type ActionKind = 'run' | 'read' | 'write' | 'patch';

export interface RunAction {
  kind: 'run';
  command: string;
  language?: string;
}

export interface ReadAction {
  kind: 'read';
  path: string;
  startLine?: number;
  endLine?: number;
}

export interface WriteAction {
  kind: 'write';
  path: string;
  content: string;
}

export interface PatchHunk {
  search: string;
  replace: string;
}

export interface PatchAction {
  kind: 'patch';
  path: string;
  hunks: PatchHunk[];
  rawPatch: string;
}

export type TermLinkAction = RunAction | ReadAction | WriteAction | PatchAction;

export interface ParsedBlock {
  blockId: string;
  action: TermLinkAction;
  isProtocolBlock: boolean;
  language: string;
  rawHeader: string;
}

export interface SessionInfo {
  id: string;
  name: string;
  cwd: string;
  shell: string;
  runningRequestId: string | null;
  createdAt: number;
}

export interface HostInfo {
  version: string;
  platform: string;
  arch: string;
  shell: string;
  workspaceRoot: string;
  allowOutsideCwd: boolean;
  mode: ExecutionMode;
  hostname: string;
  port: number;
  redactSecrets: boolean;
  undoCount: number;
  lastUndoSummary: string | null;
}

export interface ExecutionRequest {
  requestId: string;
  sessionId: string;
  blockId?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  action: TermLinkAction;
  forceManual?: boolean;
  timeoutMs?: number;
}

export interface PendingApproval {
  requestId: string;
  sessionId: string;
  blockId?: string;
  sourceUrl?: string;
  action: TermLinkAction;
  safety: SafetyLevel;
  reason: string;
  cwd: string;
  createdAt: number;
}

export interface ExecutionResult {
  requestId: string;
  sessionId: string;
  blockId?: string;
  action: TermLinkAction;
  status: 'success' | 'error' | 'killed' | 'rejected' | 'timeout';
  exitCode: number | null;
  stdout: string;
  stderr: string;
  combinedOutput: string;
  aiFormatted: string;
  cwd: string;
  durationMs: number;
  truncated: boolean;
  redactedCount?: number;
  timestamp: number;
}

export interface ContextSnapshot {
  cwd: string;
  gitBranch: string | null;
  gitStatus: string | null;
  tree: string;
  formattedForAI: string;
}

export interface UndoOutcome {
  ok: boolean;
  message: string;
  restoredPath?: string;
  undoCount: number;
}

// Client -> Server WebSocket Messages
export type ClientMessage =
  | { type: 'auth'; token: string; clientName?: string }
  | { type: 'ping'; ts: number }
  | { type: 'exec:request'; payload: ExecutionRequest }
  | { type: 'exec:approve'; requestId: string; editedAction?: TermLinkAction }
  | { type: 'exec:reject'; requestId: string; reason?: string }
  | { type: 'exec:kill'; requestId: string }
  | { type: 'mode:set'; mode: ExecutionMode }
  | { type: 'session:create'; name?: string; cwd?: string }
  | { type: 'session:delete'; sessionId: string }
  | { type: 'session:reset'; sessionId: string }
  | { type: 'undo:last' }
  | { type: 'context:collect'; sessionId?: string }
  | { type: 'state:sync' };

// Server -> Client WebSocket Messages
export type ServerMessage =
  | { type: 'auth:ok'; host: HostInfo; sessions: SessionInfo[]; pending: PendingApproval[]; history: ExecutionResult[] }
  | { type: 'auth:error'; message: string }
  | { type: 'pong'; ts: number }
  | { type: 'state:update'; host: HostInfo; sessions: SessionInfo[]; pending: PendingApproval[] }
  | { type: 'exec:pending'; approval: PendingApproval }
  | { type: 'exec:started'; requestId: string; sessionId: string; blockId?: string; action: TermLinkAction; cwd: string; timestamp: number }
  | { type: 'exec:chunk'; requestId: string; sessionId: string; stream: 'stdout' | 'stderr'; data: string }
  | { type: 'exec:complete'; result: ExecutionResult }
  | { type: 'undo:result'; outcome: UndoOutcome }
  | { type: 'context:result'; snapshot: ContextSnapshot }
  | { type: 'error'; message: string; requestId?: string };

export const PROTOCOL_VERSION = '0.3.0';
export const DEFAULT_PORT = 4242;
