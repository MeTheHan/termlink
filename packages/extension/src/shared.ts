import {
  DEFAULT_PORT,
  type ExecutionMode,
  type ExecutionRequest,
  type ExecutionResult,
  type HostInfo,
  type PendingApproval,
  type SessionInfo,
  type TermLinkAction
} from '@termlink/protocol';

export interface ExtensionSettings {
  port: number;
  token: string;
  autoRunProtocolBlocks: boolean;
  autoSendOutput: boolean;
  maxAutoSteps: number;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  port: DEFAULT_PORT,
  token: '',
  autoRunProtocolBlocks: true,
  autoSendOutput: false,
  maxAutoSteps: 15
};

export interface LiveRunState {
  requestId: string;
  sessionId: string;
  blockId?: string;
  action: TermLinkAction;
  cwd: string;
  output: string;
  status: 'running' | ExecutionResult['status'];
  exitCode: number | null;
  aiFormatted?: string;
  durationMs?: number;
  redactedCount?: number;
  timestamp: number;
}

export interface BridgeSnapshot {
  connected: boolean;
  connecting: boolean;
  lastError: string | null;
  settings: ExtensionSettings;
  host: HostInfo | null;
  sessions: SessionInfo[];
  pending: PendingApproval[];
  runs: LiveRunState[];
}

// Extension internal runtime messages (Content/SidePanel <-> Background)
export type ExtRequestMessage =
  | { type: 'EXT_GET_SNAPSHOT' }
  | { type: 'EXT_SAVE_SETTINGS'; settings: Partial<ExtensionSettings> }
  | { type: 'EXT_EXEC_REQUEST'; payload: ExecutionRequest }
  | { type: 'EXT_EXEC_APPROVE'; requestId: string; editedAction?: TermLinkAction }
  | { type: 'EXT_EXEC_REJECT'; requestId: string; reason?: string }
  | { type: 'EXT_EXEC_KILL'; requestId: string }
  | { type: 'EXT_MODE_SET'; mode: ExecutionMode }
  | { type: 'EXT_SESSION_CREATE'; name?: string }
  | { type: 'EXT_SESSION_DELETE'; sessionId: string }
  | { type: 'EXT_SESSION_RESET'; sessionId: string }
  | { type: 'EXT_UNDO_LAST' }
  | { type: 'EXT_COLLECT_CONTEXT'; sessionId?: string }
  | { type: 'EXT_INJECT_TO_ACTIVE_TAB'; text: string; autoSubmit?: boolean };

export type ExtEventMessage =
  | { type: 'EXT_SNAPSHOT_UPDATED'; snapshot: BridgeSnapshot }
  | { type: 'EXT_EXEC_CHUNK'; requestId: string; blockId?: string; data: string }
  | { type: 'EXT_EXEC_COMPLETE'; result: ExecutionResult }
  | { type: 'EXT_UNDO_RESULT'; ok: boolean; message: string }
  | { type: 'EXT_CONTEXT_RESULT'; formatted: string };

// Background -> Content script tab messages
export type TabCommandMessage = {
  type: 'CONTENT_INSERT_TEXT';
  text: string;
  autoSubmit?: boolean;
};
