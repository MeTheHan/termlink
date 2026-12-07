import { ANSI_THEME_CSS } from '@termlink/protocol';

/**
 * Self-contained dark-mode Local Web Console & 1-Click Extension Pairing page.
 * Served exclusively on 127.0.0.1 with zero external CDN dependencies.
 */
export function renderDashboardHtml(port: number, isPairPage: boolean): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TermLink — Local Bridge Console</title>
<style>
  :root {
    --bg: #070a0f;
    --surface: rgba(16, 21, 30, 0.88);
    --surface-2: #161e2b;
    --border: rgba(148, 163, 184, 0.14);
    --border-strong: rgba(148, 163, 184, 0.25);
    --text: #eef2f7;
    --muted: #8b95a5;
    --accent: #10b981;
    --accent-2: #06b6d4;
    --accent-dim: rgba(16, 185, 129, 0.13);
    --amber: #f59e0b;
    --red: #ef4444;
    --blue: #3b82f6;
    --mono: "JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --ease: cubic-bezier(0.16, 1, 0.3, 1);
  }
  * { box-sizing: border-box; }
  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(148,163,184,0.22); border-radius: 999px; }
  @keyframes fadeSlide {
    from { opacity: 0; transform: translateY(6px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes shimmer {
    0% { transform: translateX(-100%); }
    100% { transform: translateX(260%); }
  }
  @keyframes pulseRing {
    0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.55); }
    50% { box-shadow: 0 0 0 4px rgba(16, 185, 129, 0); }
  }
  body {
    margin: 0;
    background: var(--bg);
    background-image: radial-gradient(ellipse 75% 32% at 50% -10%, rgba(16, 185, 129, 0.12), transparent);
    color: var(--text);
    font-family: var(--sans);
    line-height: 1.5;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    -webkit-font-smoothing: antialiased;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 24px;
    border-bottom: 1px solid var(--border);
    background: rgba(13, 18, 26, 0.84);
    backdrop-filter: blur(12px);
    gap: 16px;
    flex-wrap: wrap;
    position: sticky;
    top: 0;
    z-index: 20;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 700;
    font-size: 16px;
    letter-spacing: -0.025em;
  }
  .logo {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: linear-gradient(135deg, var(--accent), var(--accent-2));
    display: grid;
    place-items: center;
    font-family: var(--mono);
    font-weight: 800;
    font-size: 13px;
    color: #03150e;
    box-shadow: 0 4px 14px rgba(16, 185, 129, 0.28);
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 11px;
    border-radius: 999px;
    font-size: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    font-family: var(--mono);
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--red); }
  .dot.ok { background: var(--accent); animation: pulseRing 2.4s ease-in-out infinite; }
  main {
    max-width: 1060px;
    width: 100%;
    margin: 0 auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
  }
  .pair-banner {
    display: ${isPairPage ? 'flex' : 'none'};
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 16px 20px;
    border-radius: 12px;
    background: var(--accent-dim);
    border: 1px solid rgba(16, 185, 129, 0.38);
    flex-wrap: wrap;
    animation: fadeSlide 0.25s var(--ease);
  }
  .pair-banner h2 { margin: 0 0 4px 0; font-size: 15px; color: #6ee7b7; }
  .pair-banner p { margin: 0; font-size: 13px; color: var(--text); }
  .tabs-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 12px;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .tab-btn.active {
    background: var(--surface-2);
    color: var(--text);
    border-color: rgba(16, 185, 129, 0.45);
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
    backdrop-filter: blur(8px);
  }
  .card-header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    font-weight: 700;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .segmented {
    display: inline-flex;
    background: #0a0e15;
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 3px;
    gap: 3px;
  }
  .segmented button {
    border: 0;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    padding: 5px 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.16s ease;
  }
  .segmented button.active {
    background: linear-gradient(180deg, #1d2738, #151d2b);
    color: var(--text);
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.08);
  }
  .btn {
    border: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--text);
    padding: 7px 13px;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.12s var(--ease);
  }
  .btn:hover { background: #212c3f; transform: translateY(-0.5px); }
  .btn:active { transform: scale(0.97); }
  .btn.primary { background: linear-gradient(135deg, var(--accent), #0ea5a0); color: #03150e; border-color: transparent; }
  .btn.primary:hover { background: linear-gradient(135deg, #34d399, #22d3ee); }
  .btn.danger { background: rgba(239, 68, 68, 0.15); color: #fca5a5; border-color: rgba(239, 68, 68, 0.35); }
  .btn.warn { background: rgba(245, 158, 11, 0.15); color: #fde68a; border-color: rgba(245, 158, 11, 0.38); }
  .auth-bar { display: flex; gap: 8px; padding: 14px 16px; align-items: center; }
  input[type="text"], input[type="password"] {
    flex: 1;
    background: #06090d;
    border: 1px solid var(--border);
    color: var(--text);
    padding: 8px 12px;
    border-radius: 8px;
    font-family: var(--mono);
    font-size: 13px;
    outline: none;
    transition: border-color 0.15s ease;
  }
  input:focus { border-color: var(--accent); }
  .pending-list, .feed { display: flex; flex-direction: column; gap: 11px; padding: 14px 16px; }
  .empty { color: var(--muted); font-size: 13px; text-align: center; padding: 20px; }
  .entry {
    position: relative;
    background: #06090d;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    animation: fadeSlide 0.22s var(--ease);
  }
  .entry.running { border-color: rgba(59, 130, 246, 0.45); }
  .entry.running::before {
    content: "";
    position: absolute;
    top: 0; left: 0; width: 45%; height: 2px;
    background: linear-gradient(90deg, transparent, var(--blue), var(--accent-2), transparent);
    animation: shimmer 1.4s ease-in-out infinite;
  }
  .entry-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background: var(--surface-2);
    border-bottom: 1px solid var(--border);
    font-family: var(--mono);
    font-size: 12px;
    gap: 10px;
  }
  .badge {
    padding: 2px 7px;
    border-radius: 5px;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
  }
  .badge.ok { background: rgba(16,185,129,0.18); color: #6ee7b7; }
  .badge.err { background: rgba(239,68,68,0.18); color: #fca5a5; }
  .badge.run { background: rgba(59,130,246,0.2); color: #93c5fd; }
  .badge.warn { background: rgba(245,158,11,0.18); color: #fcd34d; }
  .badge.shield { background: rgba(6,182,212,0.18); color: #67e8f9; text-transform: none; }
  .diff-box { padding: 6px 0; font-family: var(--mono); font-size: 12px; border-bottom: 1px solid var(--border); }
  .diff-r { padding: 1px 12px; color: #fca5a5; background: rgba(239,68,68,0.15); white-space: pre-wrap; }
  .diff-a { padding: 1px 12px; color: #6ee7b7; background: rgba(16,185,129,0.15); white-space: pre-wrap; }
  pre {
    margin: 0;
    padding: 12px;
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.5;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 360px;
    overflow-y: auto;
  }
  .cmd-form {
    display: flex;
    gap: 8px;
    padding: 12px 16px;
    border-top: 1px solid var(--border);
    background: var(--surface-2);
  }
  ${ANSI_THEME_CSS}
</style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo">&gt;_</div>
      <span>TermLink Console</span>
      <span class="pill"><span id="statusDot" class="dot"></span><span id="statusText">Disconnected</span></span>
    </div>
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <button class="btn warn" id="undoBtn" style="display:none">↩ Undo</button>
      <span class="pill" id="cwdPill">cwd: —</span>
      <div class="segmented" id="modeControl">
        <button data-mode="ask">Ask</button>
        <button data-mode="safe-auto">Safe-Auto</button>
        <button data-mode="full-auto">Full-Auto</button>
      </div>
    </div>
  </header>

  <main>
    <div class="pair-banner" id="pairBanner">
      <div>
        <h2 id="pairTitle">Extension Pairing Ready</h2>
        <p id="pairSub">If the TermLink Chrome Extension is installed, it will auto-pair with this tab in a moment. Otherwise copy your token below.</p>
      </div>
      <button class="btn primary" id="copyTokenBtn">Copy Token</button>
    </div>

    <div class="tabs-bar" id="tabsBar" style="display:none"></div>

    <div class="card" id="authCard" style="display:none">
      <div class="card-header"><span>Connect to Local Bridge</span></div>
      <div class="auth-bar">
        <input id="tokenInput" type="password" placeholder="Paste your tl_... token from the terminal" />
        <button class="btn primary" id="connectBtn">Connect</button>
      </div>
    </div>

    <div class="card" id="pendingCard" style="display:none">
      <div class="card-header"><span>Pending Approvals</span></div>
      <div class="pending-list" id="pendingList"></div>
    </div>

    <div class="card">
      <div class="card-header">
        <span>Live Terminal Feed</span>
        <span id="hostMeta" style="font-family:var(--mono);font-size:11px;text-transform:none"></span>
      </div>
      <div class="feed" id="feed">
        <div class="empty">No commands executed yet. Run a command below or from ChatGPT, Claude, Gemini, or DeepSeek.</div>
      </div>
      <form class="cmd-form" id="cmdForm">
        <input id="cmdInput" type="text" placeholder="Test local command (e.g. git status, node -v, ls)..." autocomplete="off" />
        <button class="btn primary" type="submit">Run</button>
      </form>
    </div>
  </main>

<script>
(function() {
  const PORT = ${port};
  let ws = null;
  let token = '';
  let activeSessionId = 'default';
  let sessions = [];
  const entries = new Map();

  const FG = {
    30:'ansi-black',31:'ansi-red',32:'ansi-green',33:'ansi-yellow',34:'ansi-blue',35:'ansi-magenta',36:'ansi-cyan',37:'ansi-white',
    90:'ansi-bright-black',91:'ansi-bright-red',92:'ansi-bright-green',93:'ansi-bright-yellow',94:'ansi-bright-blue',95:'ansi-bright-magenta',96:'ansi-bright-cyan',97:'ansi-bright-white'
  };

  function parseHashToken() {
    const hash = window.location.hash.replace(/^#/, '');
    return new URLSearchParams(hash).get('token') || '';
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function ansiToHtml(input) {
    const str = String(input).replace(/\\r\\n/g, '\\n').replace(/\\u001b\\][^\\u0007\\u001b]*(?:\\u0007|\\u001b\\\\)|\\u001b\\[[0-9;?]*[A-LN-Za-ln-z]/g, '');
    const rx = /\\u001b\\[([0-9;]*)m/g;
    let fg = '', bold = false, dim = false, open = false, out = '', last = 0, m;
    while ((m = rx.exec(str)) !== null) {
      if (m.index > last) out += escapeHtml(str.slice(last, m.index));
      last = rx.lastIndex;
      const codes = (m[1] || '0').split(';').map(x => parseInt(x, 10) || 0);
      for (const c of codes) {
        if (c === 0) { fg = ''; bold = false; dim = false; }
        else if (c === 1) bold = true;
        else if (c === 2) dim = true;
        else if (c === 22) { bold = false; dim = false; }
        else if (c === 39) fg = '';
        else if (FG[c]) fg = FG[c];
      }
      if (open) { out += '</span>'; open = false; }
      const cls = [fg, bold ? 'ansi-bold' : '', dim ? 'ansi-dim' : ''].filter(Boolean);
      if (cls.length) { out += '<span class="' + cls.join(' ') + '">'; open = true; }
    }
    if (last < str.length) out += escapeHtml(str.slice(last));
    if (open) out += '</span>';
    return out;
  }

  function setStatus(ok, text) {
    document.getElementById('statusDot').className = ok ? 'dot ok' : 'dot';
    document.getElementById('statusText').textContent = text;
  }

  function renderMode(mode) {
    document.querySelectorAll('#modeControl button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
  }

  function renderTabs() {
    const bar = document.getElementById('tabsBar');
    if (!sessions.length) { bar.style.display = 'none'; return; }
    bar.style.display = 'flex';
    const active = sessions.find(s => s.id === activeSessionId) || sessions[0];
    if (active) {
      activeSessionId = active.id;
      document.getElementById('cwdPill').textContent = 'cwd: ' + active.cwd;
    }
    bar.innerHTML = sessions.map(s => \`
      <button class="tab-btn \${s.id === activeSessionId ? 'active' : ''}" data-sess="\${escapeHtml(s.id)}">
        \${escapeHtml(s.name)}
        \${s.id !== 'default' ? '<span data-del="' + escapeHtml(s.id) + '" style="margin-left:4px;opacity:0.65">×</span>' : ''}
      </button>
    \`).join('') + '<button class="tab-btn" id="newTabBtn">+ New Tab</button>';

    bar.querySelectorAll('[data-sess]').forEach(btn => {
      btn.onclick = () => { activeSessionId = btn.dataset.sess; renderTabs(); };
    });
    bar.querySelectorAll('[data-del]').forEach(sp => {
      sp.onclick = (e) => { e.stopPropagation(); send({ type: 'session:delete', sessionId: sp.dataset.del }); };
    });
    document.getElementById('newTabBtn').onclick = () => send({ type: 'session:create' });
  }

  function actionSummary(action) {
    if (action.kind === 'run') return '$ ' + action.command;
    if (action.kind === 'read') return 'read ' + action.path;
    if (action.kind === 'patch') return 'patch ' + action.path + ' (' + action.hunks.length + ' hunks)';
    return 'write ' + action.path;
  }

  function renderPending(pending) {
    const card = document.getElementById('pendingCard');
    const list = document.getElementById('pendingList');
    if (!pending || pending.length === 0) {
      card.style.display = 'none';
      list.innerHTML = '';
      return;
    }
    card.style.display = 'block';
    list.innerHTML = pending.map(p => {
      let diffHtml = '';
      if (p.action.kind === 'patch') {
        diffHtml = '<div class="diff-box">' + p.action.hunks.map(h =>
          h.search.split('\\n').map(l => '<div class="diff-r">- ' + escapeHtml(l) + '</div>').join('') +
          h.replace.split('\\n').map(l => '<div class="diff-a">+ ' + escapeHtml(l) + '</div>').join('')
        ).join('') + '</div>';
      }
      return \`
        <div class="entry">
          <div class="entry-head">
            <span>\${escapeHtml(actionSummary(p.action))}</span>
            <span class="badge \${p.safety === 'destructive' ? 'err' : p.safety === 'mutating' ? 'warn' : 'ok'}">\${escapeHtml(p.safety)}</span>
          </div>
          \${diffHtml}
          <div style="padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
            <span style="font-size:12px;color:var(--muted)">\${escapeHtml(p.reason)} · \${escapeHtml(p.cwd)}</span>
            <div style="display:flex;gap:8px">
              <button class="btn danger" data-reject="\${escapeHtml(p.requestId)}">Reject</button>
              <button class="btn primary" data-approve="\${escapeHtml(p.requestId)}">\${p.action.kind === 'patch' ? 'Apply Patch' : 'Approve & Run'}</button>
            </div>
          </div>
        </div>
      \`;
    }).join('');

    list.querySelectorAll('[data-approve]').forEach(btn => {
      btn.onclick = () => send({ type: 'exec:approve', requestId: btn.dataset.approve });
    });
    list.querySelectorAll('[data-reject]').forEach(btn => {
      btn.onclick = () => send({ type: 'exec:reject', requestId: btn.dataset.reject, reason: 'Rejected in Local Console' });
    });
  }

  function renderFeed() {
    const feed = document.getElementById('feed');
    if (entries.size === 0) {
      feed.innerHTML = '<div class="empty">No commands executed yet. Run a command below or from ChatGPT, Claude, Gemini, or DeepSeek.</div>';
      return;
    }
    const ordered = Array.from(entries.values()).sort((a, b) => b.timestamp - a.timestamp);
    feed.innerHTML = ordered.map(e => {
      const badgeClass = e.status === 'running' ? 'run' : e.status === 'success' ? 'ok' : 'err';
      const label = e.status === 'running' ? 'RUNNING' : (e.exitCode !== null && e.exitCode !== undefined ? 'EXIT ' + e.exitCode : e.status.toUpperCase());
      return \`
        <div class="entry \${e.status === 'running' ? 'running' : ''}">
          <div class="entry-head">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">\${escapeHtml(actionSummary(e.action))}</span>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              \${e.redactedCount ? '<span class="badge shield">🛡 ' + e.redactedCount + ' redacted</span>' : ''}
              \${e.durationMs !== undefined ? '<span style="color:var(--muted)">' + e.durationMs + 'ms</span>' : ''}
              <span class="badge \${badgeClass}">\${escapeHtml(label)}</span>
              \${e.status === 'running' ? '<button class="btn danger" style="padding:2px 8px;font-size:11px" data-kill="' + escapeHtml(e.requestId) + '">Stop</button>' : ''}
            </div>
          </div>
          <pre>\${e.output ? ansiToHtml(e.output) : '<span class="ansi-dim">(no output)</span>'}</pre>
        </div>
      \`;
    }).join('');
    feed.querySelectorAll('[data-kill]').forEach(btn => {
      btn.onclick = () => send({ type: 'exec:kill', requestId: btn.dataset.kill });
    });
  }

  function syncHost(host) {
    renderMode(host.mode);
    document.getElementById('hostMeta').textContent = host.platform + ' · ' + host.shell + (host.redactSecrets ? ' · Shield ON' : '');
    const undoBtn = document.getElementById('undoBtn');
    if (host.undoCount > 0) {
      undoBtn.style.display = 'inline-block';
      undoBtn.textContent = '↩ Undo (' + host.undoCount + ')';
      undoBtn.title = host.lastUndoSummary ? 'Revert: ' + host.lastUndoSummary : 'Undo last file change';
    } else {
      undoBtn.style.display = 'none';
    }
  }

  function send(msg) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  function connect(tok) {
    token = tok.trim();
    if (!token) {
      document.getElementById('authCard').style.display = 'block';
      return;
    }
    localStorage.setItem('termlink_token', token);
    if (ws) ws.close();
    ws = new WebSocket('ws://127.0.0.1:' + PORT);
    setStatus(false, 'Connecting...');
    ws.onopen = () => send({ type: 'auth', token, clientName: 'Local Web Console' });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'auth:ok') {
        document.getElementById('authCard').style.display = 'none';
        setStatus(true, 'Connected (127.0.0.1:' + PORT + ')');
        sessions = msg.sessions || [];
        syncHost(msg.host);
        renderTabs();
        renderPending(msg.pending);
        entries.clear();
        for (const h of msg.history || []) {
          entries.set(h.requestId, {
            requestId: h.requestId, action: h.action, status: h.status, exitCode: h.exitCode,
            output: h.combinedOutput, durationMs: h.durationMs, redactedCount: h.redactedCount, timestamp: h.timestamp
          });
        }
        renderFeed();
      } else if (msg.type === 'auth:error') {
        setStatus(false, 'Auth Failed');
        document.getElementById('authCard').style.display = 'block';
      } else if (msg.type === 'state:update') {
        sessions = msg.sessions || [];
        syncHost(msg.host);
        renderTabs();
        renderPending(msg.pending);
      } else if (msg.type === 'exec:started') {
        entries.set(msg.requestId, {
          requestId: msg.requestId, action: msg.action, status: 'running', exitCode: null, output: '', timestamp: msg.timestamp
        });
        renderFeed();
      } else if (msg.type === 'exec:chunk') {
        const cur = entries.get(msg.requestId);
        if (cur) { cur.output += msg.data; renderFeed(); }
      } else if (msg.type === 'exec:complete') {
        const r = msg.result;
        entries.set(r.requestId, {
          requestId: r.requestId, action: r.action, status: r.status, exitCode: r.exitCode,
          output: r.combinedOutput, durationMs: r.durationMs, redactedCount: r.redactedCount, timestamp: r.timestamp
        });
        renderFeed();
      }
    };
    ws.onclose = () => setStatus(false, 'Disconnected');
  }

  document.querySelectorAll('#modeControl button').forEach(btn => {
    btn.onclick = () => send({ type: 'mode:set', mode: btn.dataset.mode });
  });
  document.getElementById('undoBtn').onclick = () => send({ type: 'undo:last' });
  document.getElementById('connectBtn').onclick = () => connect(document.getElementById('tokenInput').value);
  document.getElementById('copyTokenBtn').onclick = async () => {
    const t = parseHashToken() || token;
    if (t && navigator.clipboard) {
      await navigator.clipboard.writeText(t);
      document.getElementById('copyTokenBtn').textContent = 'Copied!';
      setTimeout(() => document.getElementById('copyTokenBtn').textContent = 'Copy Token', 1800);
    }
  };
  document.getElementById('cmdForm').onsubmit = (e) => {
    e.preventDefault();
    const input = document.getElementById('cmdInput');
    const cmd = input.value.trim();
    if (!cmd) return;
    input.value = '';
    send({
      type: 'exec:request',
      payload: {
        requestId: 'web_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        sessionId: activeSessionId,
        action: { kind: 'run', command: cmd }
      }
    });
  };
  window.addEventListener('termlink:paired', () => {
    document.getElementById('pairTitle').textContent = 'Chrome Extension Paired!';
    document.getElementById('pairSub').textContent = 'You can now close this tab and use TermLink on ChatGPT, Claude, Gemini, DeepSeek, or Grok.';
  });

  const initialToken = parseHashToken() || localStorage.getItem('termlink_token') || '';
  if (initialToken) connect(initialToken);
  else document.getElementById('authCard').style.display = 'block';
})();
</script>
</body>
</html>`;
}
