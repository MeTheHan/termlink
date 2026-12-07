# TermLink Protocol Specification (`v0.1.0`)

TermLink defines two minimal, open specifications:
1. **Agent Markdown Protocol** — how any browser LLM expresses local actions.
2. **Local Bridge Wire Protocol** — JSON-over-WebSocket messages between browser clients and `127.0.0.1:<port>`.

---

## 1. Agent Markdown Protocol

Any LLM can trigger three cross-platform primitives using standard Markdown fenced code blocks:

### `termlink:run` — Execute a shell command
````markdown
```termlink:run
# termlink:run
npm test
```
````

### `termlink:read` — Read a local file (with optional 1-based line range)
````markdown
```termlink:read
# termlink:read src/server.ts:1-120
```
````

### `termlink:patch` — Surgically edit an existing file (atomic `SEARCH/REPLACE` hunks)
````markdown
```termlink:patch
# termlink:patch path="src/auth.ts"
<<<<<<< SEARCH
if (!token) return next();
=======
if (!token) return res.status(401).json({ error: 'Unauthorized' });
>>>>>>> REPLACE
```
````

### `termlink:write` — Create or overwrite a local file
````markdown
```termlink:write
# termlink:write path="src/hello.ts"
export const greeting = "Hello from TermLink";
```
````

### AI Result Envelope
TermLink feeds cleaned, ANSI-stripped, smart-truncated results back to the AI using a compact, dynamically fenced envelope:

````markdown
[TermLink | run | exit: 0 | cwd: /Users/dev/app | 184ms]
```text
PASS tests/app.test.ts (12 tests)
```
````

---

## 2. Local Bridge Wire Protocol

Endpoint: `ws://127.0.0.1:<port>`

### Handshake
1. Client connects with a valid extension or loopback `Origin` header.
2. Client must send `{ "type": "auth", "token": "tl_...", "clientName": "..." }` within 5 seconds.
3. Server responds with `auth:ok` (including `host`, `sessions`, `pending`, and `history`) or `auth:error`.

### Client -> Server Messages
- `auth` — Authenticate connection
- `ping` — Heartbeat keepalive
- `exec:request` — Request execution of a `run`, `read`, or `write` action
- `exec:approve` — Approve a pending request (with optional `editedAction`)
- `exec:reject` — Reject a pending request
- `exec:kill` — Terminate the process tree of a running command
- `mode:set` — Switch mode (`ask` | `safe-auto` | `full-auto`)
- `session:create` / `session:reset` — Manage stateful sessions
- `context:collect` — Gather `.gitignore`-friendly workspace tree + git status
- `state:sync` — Request fresh snapshot

### Server -> Client Messages
- `auth:ok` / `auth:error`
- `pong`
- `state:update` — Broadcast host info, sessions, and pending queue
- `exec:pending` — New action awaiting user approval
- `exec:started` — Action began executing
- `exec:chunk` — Real-time `stdout` / `stderr` chunk
- `exec:complete` — Final structured `ExecutionResult` (raw + `aiFormatted`)
- `context:result` — Workspace `ContextSnapshot`
- `error` — Protocol/runtime error
