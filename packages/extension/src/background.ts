import type {
  ClientMessage,
  ExecutionResult,
  HostInfo,
  PendingApproval,
  ServerMessage,
  SessionInfo
} from '@termlink/protocol';
import {
  DEFAULT_SETTINGS,
  type BridgeSnapshot,
  type ExtensionSettings,
  type ExtEventMessage,
  type ExtRequestMessage,
  type LiveRunState,
  type TabCommandMessage
} from './shared.js';

let settings: ExtensionSettings = { ...DEFAULT_SETTINGS };
let ws: WebSocket | null = null;
let connected = false;
let connecting = false;
let lastError: string | null = null;
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;

let host: HostInfo | null = null;
let sessions: SessionInfo[] = [];
let pending: PendingApproval[] = [];
const runs = new Map<string, LiveRunState>();

const MAX_RUNS = 60;

function getSnapshot(): BridgeSnapshot {
  const orderedRuns = Array.from(runs.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_RUNS);
  return {
    connected,
    connecting,
    lastError,
    settings,
    host,
    sessions,
    pending,
    runs: orderedRuns
  };
}

function updateBadge(): void {
  if (!connected) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  if (pending.length > 0) {
    chrome.action.setBadgeText({ text: String(pending.length) });
    chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
  } else {
    chrome.action.setBadgeText({ text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
  }
}

function broadcastEvent(event: ExtEventMessage): void {
  chrome.runtime.sendMessage(event).catch(() => {
    // Ignore when no sidepanel/popup listener is open
  });
  chrome.tabs.query({}, (tabs) => {
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        chrome.tabs.sendMessage(tab.id, event).catch(() => {
          // Ignore tabs without content script
        });
      }
    }
  });
}

function broadcastSnapshot(): void {
  updateBadge();
  broadcastEvent({ type: 'EXT_SNAPSHOT_UPDATED', snapshot: getSnapshot() });
}

function sendWs(msg: ClientMessage): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

function clearTimers(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

function scheduleReconnect(): void {
  if (!settings.token) return;
  if (reconnectTimer) return;
  const delay = Math.min(1000 * Math.pow(1.6, reconnectAttempt), 6000);
  reconnectAttempt++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect(): void {
  clearTimers();
  if (ws) {
    try {
      ws.onclose = null;
      ws.onerror = null;
      ws.close();
    } catch {
      // ignore
    }
    ws = null;
  }

  if (!settings.token) {
    connected = false;
    connecting = false;
    lastError = 'Not paired yet — run `npx termlink` and open the pairing link.';
    broadcastSnapshot();
    return;
  }

  connecting = true;
  lastError = null;
  broadcastSnapshot();

  const url = `ws://127.0.0.1:${settings.port}`;
  try {
    ws = new WebSocket(url);
  } catch (err) {
    connecting = false;
    connected = false;
    lastError = `Connection error: ${String(err)}`;
    broadcastSnapshot();
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    sendWs({ type: 'auth', token: settings.token, clientName: 'TermLink Chrome Extension' });
  };

  ws.onmessage = (ev) => {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(String(ev.data)) as ServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'auth:ok': {
        connected = true;
        connecting = false;
        lastError = null;
        reconnectAttempt = 0;
        host = msg.host;
        sessions = msg.sessions;
        pending = msg.pending;
        runs.clear();
        for (const h of msg.history) {
          runs.set(h.requestId, {
            requestId: h.requestId,
            sessionId: h.sessionId,
            blockId: h.blockId,
            action: h.action,
            cwd: h.cwd,
            output: h.combinedOutput,
            status: h.status,
            exitCode: h.exitCode,
            aiFormatted: h.aiFormatted,
            durationMs: h.durationMs,
            redactedCount: h.redactedCount,
            timestamp: h.timestamp
          });
        }
        pingTimer = setInterval(() => {
          sendWs({ type: 'ping', ts: Date.now() });
        }, 20_000);
        broadcastSnapshot();
        return;
      }

      case 'auth:error': {
        connected = false;
        connecting = false;
        lastError = `Authentication failed: ${msg.message}`;
        broadcastSnapshot();
        return;
      }

      case 'state:update': {
        host = msg.host;
        sessions = msg.sessions;
        pending = msg.pending;
        broadcastSnapshot();
        return;
      }

      case 'exec:pending': {
        const exists = pending.some((p) => p.requestId === msg.approval.requestId);
        if (!exists) pending = [...pending, msg.approval];
        broadcastSnapshot();
        return;
      }

      case 'exec:started': {
        runs.set(msg.requestId, {
          requestId: msg.requestId,
          sessionId: msg.sessionId,
          blockId: msg.blockId,
          action: msg.action,
          cwd: msg.cwd,
          output: '',
          status: 'running',
          exitCode: null,
          timestamp: msg.timestamp
        });
        broadcastSnapshot();
        return;
      }

      case 'exec:chunk': {
        const run = runs.get(msg.requestId);
        if (run) {
          run.output += msg.data;
          broadcastEvent({
            type: 'EXT_EXEC_CHUNK',
            requestId: msg.requestId,
            blockId: run.blockId,
            data: msg.data
          });
        }
        return;
      }

      case 'exec:complete': {
        const r: ExecutionResult = msg.result;
        runs.set(r.requestId, {
          requestId: r.requestId,
          sessionId: r.sessionId,
          blockId: r.blockId,
          action: r.action,
          cwd: r.cwd,
          output: r.combinedOutput,
          status: r.status,
          exitCode: r.exitCode,
          aiFormatted: r.aiFormatted,
          durationMs: r.durationMs,
          redactedCount: r.redactedCount,
          timestamp: r.timestamp
        });
        broadcastEvent({ type: 'EXT_EXEC_COMPLETE', result: r });
        broadcastSnapshot();
        return;
      }

      case 'undo:result': {
        broadcastEvent({
          type: 'EXT_UNDO_RESULT',
          ok: msg.outcome.ok,
          message: msg.outcome.message
        });
        return;
      }

      case 'context:result': {
        broadcastEvent({ type: 'EXT_CONTEXT_RESULT', formatted: msg.snapshot.formattedForAI });
        return;
      }

      case 'error': {
        lastError = msg.message;
        broadcastSnapshot();
        return;
      }
    }
  };

  ws.onclose = () => {
    const wasConnected = connected;
    connected = false;
    connecting = false;
    clearTimers();
    if (wasConnected) {
      lastError = 'Local bridge disconnected — retrying...';
    } else if (!lastError) {
      lastError = `Cannot reach ws://127.0.0.1:${settings.port}. Is \`npx termlink\` running?`;
    }
    broadcastSnapshot();
    scheduleReconnect();
  };

  ws.onerror = () => {
    // onclose will handle reconnection
  };
}

async function init(): Promise<void> {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch {
    // Ignore on Chromium builds without sidePanel behavior API
  }

  const stored = await chrome.storage.local.get(['termlink_settings']);
  if (stored.termlink_settings) {
    settings = { ...DEFAULT_SETTINGS, ...(stored.termlink_settings as Partial<ExtensionSettings>) };
  }

  try {
    chrome.alarms.create('termlink-keepalive', { periodInMinutes: 0.5 });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === 'termlink-keepalive' && !connected && !connecting && settings.token) {
        connect();
      }
    });
  } catch {
    // Ignore if alarms API unavailable
  }

  connect();
}

chrome.runtime.onMessage.addListener((message: ExtRequestMessage, _sender, sendResponse) => {
  switch (message.type) {
    case 'EXT_GET_SNAPSHOT': {
      if (!connected && !connecting && settings.token) {
        connect();
      }
      sendResponse(getSnapshot());
      return false;
    }

    case 'EXT_SAVE_SETTINGS': {
      const prevPort = settings.port;
      const prevToken = settings.token;
      settings = { ...settings, ...message.settings };
      chrome.storage.local.set({ termlink_settings: settings }).then(() => {
        if (settings.port !== prevPort || settings.token !== prevToken || !connected) {
          reconnectAttempt = 0;
          connect();
        } else {
          broadcastSnapshot();
        }
        sendResponse({ ok: true, snapshot: getSnapshot() });
      });
      return true;
    }

    case 'EXT_EXEC_REQUEST': {
      const ok = sendWs({ type: 'exec:request', payload: message.payload });
      sendResponse({ ok, error: ok ? undefined : 'Bridge not connected' });
      return false;
    }

    case 'EXT_EXEC_APPROVE': {
      const ok = sendWs({
        type: 'exec:approve',
        requestId: message.requestId,
        editedAction: message.editedAction
      });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_EXEC_REJECT': {
      const ok = sendWs({
        type: 'exec:reject',
        requestId: message.requestId,
        reason: message.reason
      });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_EXEC_KILL': {
      const ok = sendWs({ type: 'exec:kill', requestId: message.requestId });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_MODE_SET': {
      const ok = sendWs({ type: 'mode:set', mode: message.mode });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_SESSION_CREATE': {
      const ok = sendWs({ type: 'session:create', name: message.name });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_SESSION_DELETE': {
      const ok = sendWs({ type: 'session:delete', sessionId: message.sessionId });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_SESSION_RESET': {
      const ok = sendWs({ type: 'session:reset', sessionId: message.sessionId });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_UNDO_LAST': {
      const ok = sendWs({ type: 'undo:last' });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_COLLECT_CONTEXT': {
      const ok = sendWs({ type: 'context:collect', sessionId: message.sessionId });
      sendResponse({ ok });
      return false;
    }

    case 'EXT_INJECT_TO_ACTIVE_TAB': {
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
        const activeTab = tabs[0];
        if (!activeTab?.id) {
          sendResponse({ ok: false, reason: 'No active browser tab found.' });
          return;
        }
        const cmd: TabCommandMessage = {
          type: 'CONTENT_INSERT_TEXT',
          text: message.text,
          autoSubmit: message.autoSubmit
        };
        chrome.tabs.sendMessage(activeTab.id, cmd, (resp) => {
          if (chrome.runtime.lastError) {
            sendResponse({
              ok: false,
              reason: 'Active tab is not a supported AI chat page (try refreshing the tab).'
            });
            return;
          }
          sendResponse(resp ?? { ok: true });
        });
      });
      return true;
    }
  }
  return false;
});

void init();
