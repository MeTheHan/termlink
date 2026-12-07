import {
  ansiToHtml,
  buildAgentSystemPrompt,
  buildAgentSystemPromptFromHost,
  buildPatchDiffLines,
  stripAnsi,
  type ExecutionMode,
  type TermLinkAction
} from '@termlink/protocol';
import type { BridgeSnapshot, ExtEventMessage } from './shared.js';

let snapshot: BridgeSnapshot | null = null;
let activeSessionId = 'default';
let settingsOpen = false;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const MODE_HINTS: Record<ExecutionMode, string> = {
  ask: 'Every command waits for your approval before running.',
  'safe-auto': 'Read-only commands run automatically; file writes & mutations ask first.',
  'full-auto': 'Autonomous agent loop — all commands run immediately (circuit breaker active).'
};

function showNotice(message: string, isSuccess = false, durationMs = 3500): void {
  const el = $<HTMLDivElement>('noticeBar');
  el.textContent = message;
  el.className = `notice${isSuccess ? ' ok' : ''}`;
  el.style.display = 'block';
  if (noticeTimer) clearTimeout(noticeTimer);
  if (durationMs > 0) {
    noticeTimer = setTimeout(() => {
      el.style.display = 'none';
    }, durationMs);
  }
}

function summarizeAction(action: TermLinkAction): string {
  if (action.kind === 'run') return `$ ${action.command.replace(/\s+/g, ' ').trim()}`;
  if (action.kind === 'read') return `read ${action.path}`;
  if (action.kind === 'patch') return `patch ${action.path} (${action.hunks.length}h)`;
  return `write ${action.path}`;
}

function getActiveSession() {
  const sessions = snapshot?.sessions ?? [];
  const found = sessions.find((s) => s.id === activeSessionId);
  if (found) return found;
  if (sessions[0]) {
    activeSessionId = sessions[0].id;
    return sessions[0];
  }
  return undefined;
}

function renderSessionTabs(): void {
  const bar = $<HTMLDivElement>('sessionTabs');
  const sessions = snapshot?.sessions ?? [];
  if (!snapshot?.connected || sessions.length === 0) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }

  bar.style.display = 'flex';
  bar.innerHTML = '';

  for (const sess of sessions) {
    const tab = document.createElement('button');
    tab.className = `session-tab${sess.id === activeSessionId ? ' active' : ''}`;
    tab.onclick = () => {
      activeSessionId = sess.id;
      render();
    };

    if (sess.runningRequestId) {
      const dot = document.createElement('span');
      dot.className = 'run-dot';
      tab.appendChild(dot);
    }

    const label = document.createElement('span');
    label.textContent = sess.name;
    tab.appendChild(label);

    if (sess.id !== 'default') {
      const close = document.createElement('span');
      close.className = 'close-x';
      close.textContent = '×';
      close.title = 'Close terminal session';
      close.onclick = (ev) => {
        ev.stopPropagation();
        chrome.runtime.sendMessage({ type: 'EXT_SESSION_DELETE', sessionId: sess.id });
        if (activeSessionId === sess.id) activeSessionId = 'default';
      };
      tab.appendChild(close);
    }

    bar.appendChild(tab);
  }

  const addBtn = document.createElement('button');
  addBtn.className = 'add-tab-btn';
  addBtn.textContent = '+';
  addBtn.title = 'New terminal session tab';
  addBtn.onclick = () => {
    chrome.runtime.sendMessage({ type: 'EXT_SESSION_CREATE' });
  };
  bar.appendChild(addBtn);
}

function render(): void {
  if (!snapshot) return;

  const dot = $<HTMLSpanElement>('statusDot');
  const statusText = $<HTMLSpanElement>('statusText');
  if (snapshot.connected) {
    dot.className = 'dot ok';
    statusText.textContent = `Connected · 127.0.0.1:${snapshot.settings.port}`;
  } else if (snapshot.connecting) {
    dot.className = 'dot';
    statusText.textContent = 'Connecting...';
  } else {
    dot.className = 'dot';
    statusText.textContent = 'Disconnected';
  }

  renderSessionTabs();

  const activeSession = getActiveSession();
  $<HTMLSpanElement>('cwdText').textContent = activeSession
    ? activeSession.cwd
    : snapshot.lastError || 'Start `npx termlink` to connect';

  const undoBtn = $<HTMLButtonElement>('undoBtn');
  const undoCount = snapshot.host?.undoCount ?? 0;
  if (snapshot.connected && undoCount > 0) {
    undoBtn.style.display = 'inline-block';
    undoBtn.textContent = `↩ Undo (${undoCount})`;
    undoBtn.title = snapshot.host?.lastUndoSummary
      ? `Revert last: ${snapshot.host.lastUndoSummary}`
      : 'Revert last file change';
  } else {
    undoBtn.style.display = 'none';
  }

  $<HTMLSpanElement>('hostMeta').textContent = snapshot.host
    ? `${snapshot.host.platform} · ${snapshot.host.shell}`
    : '';

  // Sync mode buttons
  const currentMode: ExecutionMode = snapshot.host?.mode ?? 'ask';
  document.querySelectorAll<HTMLButtonElement>('#modeControl button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === currentMode);
    btn.disabled = !snapshot?.connected;
  });
  $<HTMLDivElement>('modeHint').textContent = MODE_HINTS[currentMode];

  $<HTMLButtonElement>('attachContextBtn').disabled = !snapshot.connected;
  $<HTMLInputElement>('cmdInput').disabled = !snapshot.connected;

  // Sync settings inputs only when closed so we don't clobber user typing
  if (!settingsOpen) {
    $<HTMLInputElement>('portInput').value = String(snapshot.settings.port);
    $<HTMLInputElement>('tokenInput').value = snapshot.settings.token;
    $<HTMLInputElement>('autoRunToggle').checked = snapshot.settings.autoRunProtocolBlocks;
    $<HTMLInputElement>('autoSendToggle').checked = snapshot.settings.autoSendOutput;
    $<HTMLInputElement>('maxStepsInput').value = String(snapshot.settings.maxAutoSteps);
  }

  renderPending();
  renderRuns();
}

function renderPending(): void {
  const section = $<HTMLElement>('pendingSection');
  const list = $<HTMLDivElement>('pendingList');
  const pending = snapshot?.pending ?? [];

  if (pending.length === 0) {
    section.style.display = 'none';
    list.innerHTML = '';
    return;
  }

  section.style.display = 'flex';
  $<HTMLSpanElement>('pendingCount').textContent = String(pending.length);
  list.innerHTML = '';

  for (const item of pending) {
    const card = document.createElement('div');
    card.className = 'card pending';

    const head = document.createElement('div');
    head.className = 'card-head';
    const cmdSpan = document.createElement('span');
    cmdSpan.className = 'card-cmd';
    cmdSpan.textContent = item.action.kind.toUpperCase();
    const badge = document.createElement('span');
    badge.className = `badge ${item.safety === 'destructive' ? 'err' : item.safety === 'mutating' ? 'warn' : 'ok'}`;
    badge.textContent = item.safety;
    head.append(cmdSpan, badge);

    const body = document.createElement('div');
    body.className = 'card-body';

    let textarea: HTMLTextAreaElement | null = null;

    if (item.action.kind === 'patch') {
      const diffBox = document.createElement('div');
      diffBox.className = 'diff-preview';
      const diffLines = buildPatchDiffLines(item.action.hunks);
      for (const dl of diffLines) {
        const lineEl = document.createElement('div');
        lineEl.className = `diff-line ${dl.type}`;
        lineEl.textContent = dl.text;
        diffBox.appendChild(lineEl);
      }
      body.appendChild(diffBox);
    } else {
      textarea = document.createElement('textarea');
      textarea.className = 'edit-box';
      textarea.value =
        item.action.kind === 'run'
          ? item.action.command
          : item.action.kind === 'read'
            ? item.action.path
            : `${item.action.path}\n---\n${item.action.content}`;
      textarea.readOnly = item.action.kind !== 'run';
      body.appendChild(textarea);
    }

    const reason = document.createElement('div');
    reason.style.cssText = 'font-size:11px;color:#8b949e;margin-bottom:8px;';
    reason.textContent = `${item.reason} · ${item.cwd}`;

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';

    const rejectBtn = document.createElement('button');
    rejectBtn.className = 'btn danger sm';
    rejectBtn.textContent = 'Reject';
    rejectBtn.onclick = () => {
      chrome.runtime.sendMessage({
        type: 'EXT_EXEC_REJECT',
        requestId: item.requestId,
        reason: 'Rejected in Side Panel'
      });
    };

    const approveBtn = document.createElement('button');
    approveBtn.className = 'btn primary sm';
    approveBtn.textContent = item.action.kind === 'patch' ? 'Apply Patch' : 'Approve & Run';
    approveBtn.onclick = () => {
      const editedAction: TermLinkAction | undefined =
        item.action.kind === 'run' && textarea && textarea.value.trim() !== item.action.command.trim()
          ? { ...item.action, command: textarea.value }
          : undefined;
      chrome.runtime.sendMessage({
        type: 'EXT_EXEC_APPROVE',
        requestId: item.requestId,
        editedAction
      });
    };

    btnRow.append(rejectBtn, approveBtn);
    body.append(reason, btnRow);
    card.append(head, body);
    list.appendChild(card);
  }
}

function renderRuns(): void {
  const list = $<HTMLDivElement>('runsList');
  const runs = snapshot?.runs ?? [];

  if (runs.length === 0) {
    list.innerHTML = `<div class="empty">Run <code>npx termlink-ai</code> in your project folder, open the 1-click pairing link, and click <strong>Inject Agent Prompt</strong> on ChatGPT, Claude, Gemini, or DeepSeek.</div>`;
    return;
  }

  list.innerHTML = '';
  for (const run of runs) {
    const card = document.createElement('div');
    card.className = `card${run.status === 'running' ? ' running' : ''}`;

    const head = document.createElement('div');
    head.className = 'card-head';
    const cmdSpan = document.createElement('span');
    cmdSpan.className = 'card-cmd';
    cmdSpan.textContent = summarizeAction(run.action);
    cmdSpan.title = summarizeAction(run.action);

    const badge = document.createElement('span');
    badge.className = `badge ${run.status === 'running' ? 'run' : run.status === 'success' ? 'ok' : 'err'}`;
    badge.textContent =
      run.status === 'running'
        ? 'RUNNING'
        : run.exitCode !== null
          ? `EXIT ${run.exitCode}`
          : run.status.toUpperCase();

    head.append(cmdSpan, badge);

    const pre = document.createElement('pre');
    pre.className = 'output-pre';
    pre.dataset.runId = run.requestId;
    pre.innerHTML = run.output ? ansiToHtml(run.output) : '<span class="ansi-dim">(no output)</span>';

    const foot = document.createElement('div');
    foot.className = 'card-foot';
    const meta = document.createElement('div');
    meta.className = 'foot-meta';
    const durSpan = document.createElement('span');
    durSpan.textContent = run.durationMs !== undefined ? `${run.durationMs}ms` : 'streaming...';
    meta.appendChild(durSpan);

    if (run.redactedCount && run.redactedCount > 0) {
      const shield = document.createElement('span');
      shield.className = 'badge shield';
      shield.textContent = `🛡 ${run.redactedCount} redacted`;
      meta.appendChild(shield);
    }

    const actions = document.createElement('div');
    actions.className = 'btn-row';

    if (run.status === 'running') {
      const stopBtn = document.createElement('button');
      stopBtn.className = 'btn danger sm';
      stopBtn.textContent = 'Stop';
      stopBtn.onclick = () => {
        chrome.runtime.sendMessage({ type: 'EXT_EXEC_KILL', requestId: run.requestId });
      };
      actions.appendChild(stopBtn);
    } else {
      if (run.output) {
        const copyBtn = document.createElement('button');
        copyBtn.className = 'btn sm';
        copyBtn.textContent = 'Copy';
        copyBtn.onclick = async () => {
          await navigator.clipboard.writeText(stripAnsi(run.output));
          copyBtn.textContent = '✓';
          setTimeout(() => {
            copyBtn.textContent = 'Copy';
          }, 1400);
        };
        actions.appendChild(copyBtn);
      }

      if (run.aiFormatted) {
        const sendBtn = document.createElement('button');
        sendBtn.className = 'btn sm';
        sendBtn.textContent = '↩ Send to AI';
        sendBtn.onclick = () => {
          chrome.runtime.sendMessage(
            { type: 'EXT_INJECT_TO_ACTIVE_TAB', text: run.aiFormatted!, autoSubmit: false },
            (res: { ok?: boolean; reason?: string } | undefined) => {
              if (res?.ok) {
                showNotice('Output inserted into active AI chat box.', true, 2000);
              } else {
                showNotice(res?.reason || 'Could not insert into active tab.');
              }
            }
          );
        };
        actions.appendChild(sendBtn);
      }
    }

    foot.append(meta, actions);
    card.append(head, pre, foot);
    list.appendChild(card);
  }
}

function getPromptText(): string {
  if (snapshot?.host) {
    return buildAgentSystemPromptFromHost(snapshot.host, snapshot.sessions[0]?.cwd);
  }
  return buildAgentSystemPrompt();
}

// Wire UI events
$<HTMLButtonElement>('settingsToggleBtn').onclick = () => {
  settingsOpen = !settingsOpen;
  $<HTMLElement>('settingsPanel').style.display = settingsOpen ? 'flex' : 'none';
};

$<HTMLButtonElement>('openConsoleBtn').onclick = () => {
  const port = snapshot?.settings.port ?? 4242;
  const token = snapshot?.settings.token ?? '';
  const url = token
    ? `http://127.0.0.1:${port}/#token=${encodeURIComponent(token)}`
    : `http://127.0.0.1:${port}/`;
  chrome.tabs.create({ url });
};

$<HTMLButtonElement>('saveSettingsBtn').onclick = () => {
  const port = Number.parseInt($<HTMLInputElement>('portInput').value, 10) || 4242;
  const token = $<HTMLInputElement>('tokenInput').value.trim();
  const autoRunProtocolBlocks = $<HTMLInputElement>('autoRunToggle').checked;
  const autoSendOutput = $<HTMLInputElement>('autoSendToggle').checked;
  const maxAutoSteps = Math.max(1, Number.parseInt($<HTMLInputElement>('maxStepsInput').value, 10) || 15);

  chrome.runtime.sendMessage(
    {
      type: 'EXT_SAVE_SETTINGS',
      settings: { port, token, autoRunProtocolBlocks, autoSendOutput, maxAutoSteps }
    },
    () => {
      settingsOpen = false;
      $<HTMLElement>('settingsPanel').style.display = 'none';
      showNotice('Settings saved.', true, 2000);
    }
  );
};

$<HTMLButtonElement>('copyPromptBtn').onclick = async () => {
  await navigator.clipboard.writeText(getPromptText());
  showNotice('Agent System Prompt copied to clipboard!', true, 2200);
};

$<HTMLButtonElement>('injectPromptBtn').onclick = () => {
  const prompt = getPromptText();
  chrome.runtime.sendMessage(
    { type: 'EXT_INJECT_TO_ACTIVE_TAB', text: prompt, autoSubmit: false },
    (res: { ok?: boolean; reason?: string } | undefined) => {
      if (res?.ok) {
        showNotice('Agent Prompt inserted into chat! Press Enter to send.', true, 2600);
      } else {
        showNotice(res?.reason || 'Open ChatGPT, Claude, Gemini, or DeepSeek first.');
      }
    }
  );
};

$<HTMLButtonElement>('attachContextBtn').onclick = () => {
  const sessionId = getActiveSession()?.id ?? 'default';
  chrome.runtime.sendMessage({ type: 'EXT_COLLECT_CONTEXT', sessionId });
};

$<HTMLButtonElement>('undoBtn').onclick = () => {
  chrome.runtime.sendMessage({ type: 'EXT_UNDO_LAST' });
};

$<HTMLButtonElement>('resetCwdBtn').onclick = () => {
  const sessionId = getActiveSession()?.id ?? 'default';
  chrome.runtime.sendMessage({ type: 'EXT_SESSION_RESET', sessionId });
};

document.querySelectorAll<HTMLButtonElement>('#modeControl button').forEach((btn) => {
  btn.onclick = () => {
    const mode = btn.dataset.mode as ExecutionMode | undefined;
    if (mode) {
      chrome.runtime.sendMessage({ type: 'EXT_MODE_SET', mode });
    }
  };
});

$<HTMLFormElement>('cmdForm').onsubmit = (ev) => {
  ev.preventDefault();
  const input = $<HTMLInputElement>('cmdInput');
  const cmd = input.value.trim();
  if (!cmd || !snapshot?.connected) return;
  input.value = '';
  chrome.runtime.sendMessage({
    type: 'EXT_EXEC_REQUEST',
    payload: {
      requestId: `sp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: getActiveSession()?.id ?? 'default',
      action: { kind: 'run', command: cmd }
    }
  });
};

chrome.runtime.onMessage.addListener((msg: ExtEventMessage) => {
  if (msg.type === 'EXT_SNAPSHOT_UPDATED') {
    snapshot = msg.snapshot;
    render();
  } else if (msg.type === 'EXT_UNDO_RESULT') {
    showNotice(msg.message, msg.ok, 2800);
  } else if (msg.type === 'EXT_EXEC_CHUNK') {
    const pre = document.querySelector<HTMLPreElement>(`pre[data-run-id="${msg.requestId}"]`);
    const run = snapshot?.runs.find((r) => r.requestId === msg.requestId);
    if (run) {
      run.output += msg.data;
    }
    if (pre) {
      pre.innerHTML = ansiToHtml(run ? run.output : msg.data);
      pre.scrollTop = pre.scrollHeight;
    }
  } else if (msg.type === 'EXT_CONTEXT_RESULT') {
    chrome.runtime.sendMessage(
      { type: 'EXT_INJECT_TO_ACTIVE_TAB', text: msg.formatted, autoSubmit: false },
      (res: { ok?: boolean; reason?: string } | undefined) => {
        if (res?.ok) {
          showNotice('Workspace tree & git status attached to chat!', true, 2600);
        } else {
          showNotice(res?.reason || 'Context collected, but could not find active AI chat tab.');
        }
      }
    );
  }
});

chrome.runtime.sendMessage({ type: 'EXT_GET_SNAPSHOT' }, (resp: BridgeSnapshot | undefined) => {
  if (resp) {
    snapshot = resp;
    render();
  }
});
