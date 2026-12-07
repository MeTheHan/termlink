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
    --bg: #090c10;
    --surface: #10151d;
    --surface-2: #161d28;
    --border: #232d3d;
    --text: #e6edf3;
    --muted: #8b949e;
    --accent: #10b981;
    --accent-dim: rgba(16, 185, 129, 0.14);
    --amber: #f59e0b;
    --red: #ef4444;
    --blue: #3b82f6;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    line-height: 1.5;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 24px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    gap: 16px;
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 700;
    font-size: 16px;
    letter-spacing: -0.02em;
  }
  .logo {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: linear-gradient(135deg, #10b981, #06b6d4);
    display: grid;
    place-items: center;
    font-family: var(--mono);
    font-weight: 800;
    font-size: 13px;
    color: #04130e;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--muted);
    font-family: var(--mono);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--red);
  }
  .dot.ok { background: var(--accent); box-shadow: 0 0 8px var(--accent); }
  main {
    max-width: 1040px;
    width: 100%;
    margin: 0 auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 20px;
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
    border: 1px solid rgba(16, 185, 129, 0.35);
    flex-wrap: wrap;
  }
  .pair-banner h2 { margin: 0 0 4px 0; font-size: 15px; color: #6ee7b7; }
  .pair-banner p { margin: 0; font-size: 13px; color: var(--text); }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
  }
  .card-header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .segmented {
    display: inline-flex;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 8px;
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
  }
  .segmented button.active {
    background: var(--surface-2);
    color: var(--text);
    box-shadow: inset 0 0 0 1px var(--border);
  }
  .btn {
    border: 1px solid var(--border);
    background: var(--surface-2);
    color: var(--text);
    padding: 7px 13px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s;
  }
  .btn:hover { background: #1e2736; }
  .btn.primary { background: var(--accent); color: #04130e; border-color: transparent; }
  .btn.primary:hover { background: #34d399; }
  .btn.danger { background: rgba(239, 68, 68, 0.15); color: #fca5a5; border-color: rgba(239, 68, 68, 0.35); }
  .auth-bar {
    display: flex;
    gap: 8px;
    padding: 14px 16px;
    align-items: center;
  }
  input[type="text"], input[type="password"] {
    flex: 1;
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--text);
    padding: 8px 12px;
    border-radius: 8px;
    font-family: var(--mono);
    font-size: 13px;
    outline: none;
  }
  input:focus { border-color: var(--accent); }
  .pending-list, .feed {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
  }
  .empty { color: var(--muted); font-size: 13px; text-align: center; padding: 18px; }
  .entry {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 9px;
    overflow: hidden;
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
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
  }
  .badge.ok { background: rgba(16,185,129,0.18); color: #6ee7b7; }
  .badge.err { background: rgba(239,68,68,0.18); color: #fca5a5; }
  .badge.run { background: rgba(59,130,246,0.18); color: #93c5fd; }
  .badge.warn { background: rgba(245,158,11,0.18); color: #fcd34d; }
  pre {
    margin: 0;
    padding: 12px;
    font-family: var(--mono);
    font-size: 12.5px;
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
  const entries = new Map();

  function parseHashToken() {
    const hash = window.location.hash.replace(/^#/, '');
    const params = new URLSearchParams(hash);
    return params.get('token') || '';
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  function stripAnsi(s) {
    return String(s).replace(/[\\u001b\\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g, '');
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

  function actionSummary(action) {
    if (action.kind === 'run') return '$ ' + action.command;
    if (action.kind === 'read') return 'read ' + action.path;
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
    list.innerHTML = pending.map(p => \`
      <div class="entry">
        <div class="entry-head">
          <span>\${escapeHtml(actionSummary(p.action))}</span>
          <span class="badge \${p.safety === 'destructive' ? 'err' : p.safety === 'mutating' ? 'warn' : 'ok'}">\${escapeHtml(p.safety)}</span>
        </div>
        <div style="padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <span style="font-size:12px;color:var(--muted)">\${escapeHtml(p.reason)} · \${escapeHtml(p.cwd)}</span>
          <div style="display:flex;gap:8px">
            <button class="btn danger" data-reject="\${escapeHtml(p.requestId)}">Reject</button>
            <button class="btn primary" data-approve="\${escapeHtml(p.requestId)}">Approve &amp; Run</button>
          </div>
        </div>
      </div>
    \`).join('');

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
        <div class="entry">
          <div class="entry-head">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">\${escapeHtml(actionSummary(e.action))}</span>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              \${e.durationMs !== undefined ? '<span style="color:var(--muted)">' + e.durationMs + 'ms</span>' : ''}
              <span class="badge \${badgeClass}">\${escapeHtml(label)}</span>
              \${e.status === 'running' ? '<button class="btn danger" style="padding:2px 8px;font-size:11px" data-kill="' + escapeHtml(e.requestId) + '">Stop</button>' : ''}
            </div>
          </div>
          <pre>\${escapeHtml(stripAnsi(e.output || '(no output)'))}</pre>
        </div>
      \`;
    }).join('');
    feed.querySelectorAll('[data-kill]').forEach(btn => {
      btn.onclick = () => send({ type: 'exec:kill', requestId: btn.dataset.kill });
    });
  }

  function send(msg) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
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
    ws.onopen = () => {
      send({ type: 'auth', token, clientName: 'Local Web Console' });
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'auth:ok') {
        document.getElementById('authCard').style.display = 'none';
        setStatus(true, 'Connected (127.0.0.1:' + PORT + ')');
        renderMode(msg.host.mode);
        document.getElementById('hostMeta').textContent = msg.host.platform + ' · ' + msg.host.shell;
        if (msg.sessions[0]) {
          activeSessionId = msg.sessions[0].id;
          document.getElementById('cwdPill').textContent = 'cwd: ' + msg.sessions[0].cwd;
        }
        renderPending(msg.pending);
        entries.clear();
        for (const h of msg.history || []) {
          entries.set(h.requestId, {
            requestId: h.requestId,
            action: h.action,
            status: h.status,
            exitCode: h.exitCode,
            output: h.combinedOutput,
            durationMs: h.durationMs,
            timestamp: h.timestamp
          });
        }
        renderFeed();
      } else if (msg.type === 'auth:error') {
        setStatus(false, 'Auth Failed');
        document.getElementById('authCard').style.display = 'block';
      } else if (msg.type === 'state:update') {
        renderMode(msg.host.mode);
        const sess = msg.sessions.find(s => s.id === activeSessionId) || msg.sessions[0];
        if (sess) document.getElementById('cwdPill').textContent = 'cwd: ' + sess.cwd;
        renderPending(msg.pending);
      } else if (msg.type === 'exec:started') {
        entries.set(msg.requestId, {
          requestId: msg.requestId,
          action: msg.action,
          status: 'running',
          exitCode: null,
          output: '',
          timestamp: msg.timestamp
        });
        renderFeed();
      } else if (msg.type === 'exec:chunk') {
        const cur = entries.get(msg.requestId);
        if (cur) {
          cur.output += msg.data;
          renderFeed();
        }
      } else if (msg.type === 'exec:complete') {
        const r = msg.result;
        entries.set(r.requestId, {
          requestId: r.requestId,
          action: r.action,
          status: r.status,
          exitCode: r.exitCode,
          output: r.combinedOutput,
          durationMs: r.durationMs,
          timestamp: r.timestamp
        });
        renderFeed();
      }
    };
    ws.onclose = () => setStatus(false, 'Disconnected');
  }

  document.querySelectorAll('#modeControl button').forEach(btn => {
    btn.onclick = () => send({ type: 'mode:set', mode: btn.dataset.mode });
  });

  document.getElementById('connectBtn').onclick = () => {
    connect(document.getElementById('tokenInput').value);
  };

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

  // Extension content script fires this event when auto-pairing succeeds
  window.addEventListener('termlink:paired', () => {
    document.getElementById('pairTitle').textContent = 'Chrome Extension Paired!';
    document.getElementById('pairSub').textContent = 'You can now close this tab and use TermLink on ChatGPT, Claude, Gemini, DeepSeek, or Grok.';
  });

  const initialToken = parseHashToken() || localStorage.getItem('termlink_token') || '';
  if (initialToken) {
    connect(initialToken);
  } else {
    document.getElementById('authCard').style.display = 'block';
  }
})();
</script>
</body>
</html>`;
}
