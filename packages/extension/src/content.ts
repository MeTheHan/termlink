import {
  parseCodeBlock,
  stripAnsi,
  type ExecutionResult,
  type ParsedBlock
} from '@termlink/protocol';
import { insertTextIntoChat, isPageStreaming } from './editor-adapter.js';
import type { BridgeSnapshot, ExtEventMessage, TabCommandMessage } from './shared.js';

interface MountedWidget {
  pre: HTMLElement;
  hostEl: HTMLElement;
  shadow: ShadowRoot;
  parsed: ParsedBlock;
  lastRawText: string;
  lastMutatedAt: number;
  activeRequestId: string | null;
  lastResult: ExecutionResult | null;
  outputBuffer: string;
  drawerOpen: boolean;
}

let snapshot: BridgeSnapshot | null = null;
const mountedWidgets = new WeakMap<HTMLElement, MountedWidget>();
const widgetList = new Set<MountedWidget>();
const requestIdToWidget = new Map<string, MountedWidget>();
const autoTriggeredBlockIds = new Set<string>();
let autonomousStepCount = 0;

// Reset autonomous step counter whenever the human interacts with the chat input
window.addEventListener(
  'keydown',
  (ev) => {
    if (ev.isTrusted && ev.key === 'Enter' && !ev.shiftKey) {
      autonomousStepCount = 0;
    }
  },
  true
);

/**
 * 1-Click Auto-Pairing when visiting http://127.0.0.1:<port>/pair#token=...
 */
function handleLocalPairingPage(): boolean {
  const isLoopback = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  if (!isLoopback || window.location.pathname !== '/pair') return false;

  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const token = params.get('token');
  const port = Number.parseInt(window.location.port || '4242', 10);

  if (token && Number.isFinite(port)) {
    chrome.runtime.sendMessage(
      {
        type: 'EXT_SAVE_SETTINGS',
        settings: { port, token }
      },
      () => {
        window.dispatchEvent(new CustomEvent('termlink:paired'));
      }
    );
  }
  return true;
}

/**
 * Extracts a language/protocol header hint from a `<pre>` block across different AI web UIs.
 */
function extractHeaderHint(pre: HTMLElement, codeEl: HTMLElement): string {
  // 1. Standard Markdown `class="language-bash"` or `class="hljs language-termlink:run"`
  const classes = `${codeEl.className || ''} ${pre.className || ''}`;
  const langClass = classes.match(/(?:^|\s)language-([^\s]+)/i);
  if (langClass && langClass[1]) {
    return langClass[1];
  }

  // 2. Data attributes used by some highlighters
  const dataLang = codeEl.getAttribute('data-language') || pre.getAttribute('data-language');
  if (dataLang) return dataLang;

  // 3. Preceding header bar label inside the same wrapper (ChatGPT / Claude / Gemini / DeepSeek style)
  const parent = pre.parentElement;
  if (parent) {
    const prev = pre.previousElementSibling;
    if (prev) {
      const label = (prev.textContent || '').trim().split(/\s+/)[0] ?? '';
      if (label && label.length <= 28 && /^[a-z0-9:_-]+$/i.test(label)) {
        return label;
      }
    }
  }

  return '';
}

function getActionLabel(parsed: ParsedBlock): { badge: string; button: string } {
  const { action } = parsed;
  if (action.kind === 'read') {
    return { badge: `read · ${action.path}`, button: 'Read' };
  }
  if (action.kind === 'write') {
    return { badge: `write · ${action.path}`, button: 'Write' };
  }
  if (action.kind === 'patch') {
    return { badge: `patch · ${action.path}`, button: 'Patch' };
  }
  return {
    badge: parsed.isProtocolBlock ? 'termlink:run' : parsed.language || 'shell',
    button: 'Run'
  };
}

const WIDGET_CSS = `
:host {
  display: block;
  margin-top: 6px;
  margin-bottom: 10px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
}
.tl-wrap {
  background: #0d1117;
  border: 1px solid #243040;
  border-radius: 10px;
  overflow: hidden;
  color: #e6edf3;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
}
.tl-wrap.proto {
  border-color: rgba(16, 185, 129, 0.45);
}
.tl-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: #131922;
  font-size: 12px;
  flex-wrap: wrap;
}
.tl-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.tl-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  background: linear-gradient(135deg, #10b981, #06b6d4);
  color: #03140e;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 800;
  font-size: 10px;
  flex-shrink: 0;
}
.tl-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  color: #93c5fd;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 280px;
}
.tl-tag.proto { color: #6ee7b7; }
.tl-status {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #1d2633;
  color: #8b949e;
}
.tl-status.ok { background: rgba(16,185,129,0.18); color: #6ee7b7; }
.tl-status.err { background: rgba(239,68,68,0.18); color: #fca5a5; }
.tl-status.run { background: rgba(59,130,246,0.2); color: #93c5fd; }
.tl-status.warn { background: rgba(245,158,11,0.18); color: #fcd34d; }
.tl-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tl-btn {
  border: 1px solid #2b384b;
  background: #1b2432;
  color: #e6edf3;
  font-size: 11.5px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.12s ease;
}
.tl-btn:hover { background: #263245; }
.tl-btn.primary {
  background: #10b981;
  color: #03140e;
  border-color: transparent;
}
.tl-btn.primary:hover { background: #34d399; }
.tl-btn.danger {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.35);
}
.tl-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.tl-drawer {
  border-top: 1px solid #243040;
  background: #080b0f;
  padding: 10px 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 260px;
  overflow-y: auto;
  color: #d1d9e0;
}
`;

function renderWidget(w: MountedWidget): void {
  const connected = Boolean(snapshot?.connected);
  const labels = getActionLabel(w.parsed);
  const isRunning = Boolean(w.activeRequestId && !w.lastResult);
  const pendingApproval = snapshot?.pending.find((p) => p.requestId === w.activeRequestId);

  let statusText = connected ? 'ready' : 'bridge offline';
  let statusClass = connected ? '' : 'warn';

  if (pendingApproval) {
    statusText = `awaiting approval (${pendingApproval.safety})`;
    statusClass = 'warn';
  } else if (isRunning) {
    statusText = 'running...';
    statusClass = 'run';
  } else if (w.lastResult) {
    if (w.lastResult.status === 'success') {
      statusText = `exit 0 · ${w.lastResult.durationMs}ms`;
      statusClass = 'ok';
    } else {
      statusText = `${w.lastResult.status} (exit ${w.lastResult.exitCode ?? '—'})`;
      statusClass = 'err';
    }
  }

  const wrap = w.shadow.querySelector('.tl-wrap') as HTMLElement | null;
  if (!wrap) return;

  wrap.className = `tl-wrap${w.parsed.isProtocolBlock ? ' proto' : ''}`;
  const tagEl = w.shadow.querySelector('.tl-tag') as HTMLElement;
  tagEl.textContent = labels.badge;
  tagEl.className = `tl-tag${w.parsed.isProtocolBlock ? ' proto' : ''}`;

  const statusEl = w.shadow.querySelector('.tl-status') as HTMLElement;
  statusEl.textContent = statusText;
  statusEl.className = `tl-status ${statusClass}`;

  const actionsEl = w.shadow.querySelector('.tl-actions') as HTMLElement;
  actionsEl.innerHTML = '';

  if (pendingApproval) {
    const approveBtn = document.createElement('button');
    approveBtn.className = 'tl-btn primary';
    approveBtn.textContent = 'Approve';
    approveBtn.onclick = () => {
      chrome.runtime.sendMessage({ type: 'EXT_EXEC_APPROVE', requestId: pendingApproval.requestId });
    };

    const rejectBtn = document.createElement('button');
    rejectBtn.className = 'tl-btn danger';
    rejectBtn.textContent = 'Reject';
    rejectBtn.onclick = () => {
      chrome.runtime.sendMessage({
        type: 'EXT_EXEC_REJECT',
        requestId: pendingApproval.requestId,
        reason: 'Rejected inline'
      });
    };
    actionsEl.append(rejectBtn, approveBtn);
  } else if (isRunning && w.activeRequestId) {
    const stopBtn = document.createElement('button');
    stopBtn.className = 'tl-btn danger';
    stopBtn.textContent = 'Stop';
    stopBtn.onclick = () => {
      chrome.runtime.sendMessage({ type: 'EXT_EXEC_KILL', requestId: w.activeRequestId! });
    };
    actionsEl.append(stopBtn);
  } else {
    const runBtn = document.createElement('button');
    runBtn.className = 'tl-btn primary';
    runBtn.textContent = `▶ ${labels.button}`;
    runBtn.disabled = !connected;
    runBtn.title = connected
      ? 'Execute locally via TermLink'
      : 'Start `npx termlink` and pair your extension first';
    runBtn.onclick = () => dispatchWidgetExecution(w, false);
    actionsEl.append(runBtn);
  }

  if (w.lastResult) {
    const sendBtn = document.createElement('button');
    sendBtn.className = 'tl-btn';
    sendBtn.textContent = '↩ Send to AI';
    sendBtn.onclick = () => {
      const res = insertTextIntoChat(w.lastResult!.aiFormatted, false);
      if (res.ok) {
        sendBtn.textContent = '✓ Inserted';
        setTimeout(() => {
          sendBtn.textContent = '↩ Send to AI';
        }, 1600);
      }
    };
    actionsEl.append(sendBtn);
  }

  if (w.outputBuffer || w.lastResult) {
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'tl-btn';
    toggleBtn.textContent = w.drawerOpen ? 'Hide' : 'Output';
    toggleBtn.onclick = () => {
      w.drawerOpen = !w.drawerOpen;
      renderWidget(w);
    };
    actionsEl.append(toggleBtn);
  }

  let drawer = w.shadow.querySelector('.tl-drawer') as HTMLElement | null;
  if (w.drawerOpen && (w.outputBuffer || w.lastResult)) {
    if (!drawer) {
      drawer = document.createElement('div');
      drawer.className = 'tl-drawer';
      wrap.appendChild(drawer);
    }
    const text = stripAnsi(w.outputBuffer || w.lastResult?.combinedOutput || '(no output)');
    drawer.textContent = text;
    drawer.scrollTop = drawer.scrollHeight;
  } else if (drawer) {
    drawer.remove();
  }
}

function dispatchWidgetExecution(w: MountedWidget, isAuto: boolean): void {
  if (!snapshot?.connected) return;
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  w.activeRequestId = requestId;
  w.lastResult = null;
  w.outputBuffer = '';
  w.drawerOpen = true;
  requestIdToWidget.set(requestId, w);
  renderWidget(w);

  const defaultSessionId = snapshot.sessions[0]?.id ?? 'default';

  chrome.runtime.sendMessage({
    type: 'EXT_EXEC_REQUEST',
    payload: {
      requestId,
      sessionId: defaultSessionId,
      blockId: w.parsed.blockId,
      sourceUrl: window.location.href,
      sourceTitle: document.title,
      action: w.parsed.action,
      forceManual: false
    }
  });

  if (isAuto) {
    autonomousStepCount++;
  }
}

function mountWidgetForPre(pre: HTMLElement, parsed: ParsedBlock, rawText: string): MountedWidget {
  const hostEl = document.createElement('div');
  hostEl.setAttribute('data-termlink-root', 'true');
  const shadow = hostEl.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = WIDGET_CSS;
  const wrap = document.createElement('div');
  wrap.className = 'tl-wrap';
  wrap.innerHTML = `
    <div class="tl-bar">
      <div class="tl-left">
        <span class="tl-logo">&gt;_</span>
        <span class="tl-tag"></span>
        <span class="tl-status"></span>
      </div>
      <div class="tl-actions"></div>
    </div>
  `;
  shadow.append(style, wrap);

  // Insert right after the `<pre>` element without breaking host React reconciliation inside `<pre>`
  pre.insertAdjacentElement('afterend', hostEl);

  const widget: MountedWidget = {
    pre,
    hostEl,
    shadow,
    parsed,
    lastRawText: rawText,
    lastMutatedAt: Date.now(),
    activeRequestId: null,
    lastResult: null,
    outputBuffer: '',
    drawerOpen: false
  };

  mountedWidgets.set(pre, widget);
  widgetList.add(widget);
  renderWidget(widget);
  return widget;
}

function scanCodeBlocks(): void {
  const preNodes = document.querySelectorAll('pre');
  let ordinal = 0;

  for (const pre of preNodes) {
    if (!(pre instanceof HTMLElement)) continue;
    if (pre.closest('[data-termlink-root]')) continue;

    const codeEl = (pre.querySelector('code') as HTMLElement | null) ?? pre;
    const rawText = codeEl.innerText || codeEl.textContent || '';
    if (!rawText.trim()) continue;

    const headerHint = extractHeaderHint(pre, codeEl);
    const parsed = parseCodeBlock(headerHint, rawText, ordinal);
    ordinal++;

    if (!parsed) continue;

    const existing = mountedWidgets.get(pre);
    if (!existing) {
      mountWidgetForPre(pre, parsed, rawText);
    } else if (existing.lastRawText !== rawText || existing.parsed.blockId !== parsed.blockId) {
      existing.lastRawText = rawText;
      existing.parsed = parsed;
      existing.lastMutatedAt = Date.now();
      renderWidget(existing);
    }
  }

  // Clean up detached widgets
  for (const w of widgetList) {
    if (!w.pre.isConnected) {
      w.hostEl.remove();
      widgetList.delete(w);
    }
  }
}

/**
 * Stream-Completion Stability Loop:
 * Automatically triggers stable `termlink:*` protocol blocks once the AI finishes streaming,
 * respecting the max autonomous step circuit breaker and never double-executing.
 */
function checkAutoTriggerStableBlocks(): void {
  if (!snapshot?.connected) return;
  if (!snapshot.settings.autoRunProtocolBlocks) return;
  if (isPageStreaming()) return;

  const now = Date.now();
  const maxSteps = snapshot.settings.maxAutoSteps || 15;
  if (autonomousStepCount >= maxSteps) return;

  // Only consider the latest unexecuted protocol block on the page so old chat history never auto-fires
  const stableProtoWidgets = Array.from(widgetList).filter(
    (w) =>
      w.pre.isConnected &&
      w.parsed.isProtocolBlock &&
      !w.activeRequestId &&
      !autoTriggeredBlockIds.has(w.parsed.blockId) &&
      now - w.lastMutatedAt >= 950
  );

  if (stableProtoWidgets.length === 0) return;

  // On initial page load with historical conversation, mark old blocks as seen rather than auto-running them
  const latest = stableProtoWidgets[stableProtoWidgets.length - 1]!;
  if (now - pageLoadedAt < 2500) {
    for (const w of stableProtoWidgets) {
      autoTriggeredBlockIds.add(w.parsed.blockId);
    }
    return;
  }

  autoTriggeredBlockIds.add(latest.parsed.blockId);
  dispatchWidgetExecution(latest, true);
}

const pageLoadedAt = Date.now();

function handleExtensionEvent(msg: ExtEventMessage | TabCommandMessage): { ok: boolean; reason?: string } | void {
  if (msg.type === 'CONTENT_INSERT_TEXT') {
    return insertTextIntoChat(msg.text, Boolean(msg.autoSubmit));
  }

  if (msg.type === 'EXT_SNAPSHOT_UPDATED') {
    snapshot = msg.snapshot;
    for (const w of widgetList) {
      renderWidget(w);
    }
    return;
  }

  if (msg.type === 'EXT_EXEC_CHUNK') {
    const w = requestIdToWidget.get(msg.requestId);
    if (w) {
      w.outputBuffer += msg.data;
      renderWidget(w);
    }
    return;
  }

  if (msg.type === 'EXT_EXEC_COMPLETE') {
    const w = requestIdToWidget.get(msg.result.requestId);
    if (w) {
      w.lastResult = msg.result;
      w.outputBuffer = msg.result.combinedOutput;
      w.drawerOpen = true;
      renderWidget(w);

      // If auto-send output is enabled AND this was a protocol block, feed the result straight back to the AI!
      if (
        snapshot?.settings.autoSendOutput &&
        w.parsed.isProtocolBlock &&
        msg.result.status !== 'rejected'
      ) {
        insertTextIntoChat(msg.result.aiFormatted, true);
      }
    }
  }
}

function bootstrap(): void {
  if (handleLocalPairingPage()) {
    return;
  }

  chrome.runtime.sendMessage({ type: 'EXT_GET_SNAPSHOT' }, (resp: BridgeSnapshot | undefined) => {
    if (resp) {
      snapshot = resp;
      scanCodeBlocks();
    }
  });

  chrome.runtime.onMessage.addListener((msg: ExtEventMessage | TabCommandMessage, _sender, sendResponse) => {
    const res = handleExtensionEvent(msg);
    if (res) sendResponse(res);
    return false;
  });

  // Debounced DOM observer for newly streamed AI code blocks
  let scanScheduled = false;
  const observer = new MutationObserver(() => {
    if (scanScheduled) return;
    scanScheduled = true;
    window.setTimeout(() => {
      scanScheduled = false;
      scanCodeBlocks();
    }, 180);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  });

  scanCodeBlocks();
  window.setInterval(checkAutoTriggerStableBlocks, 500);
}

bootstrap();
