# TermLink Architecture Deep-Dive

TermLink was engineered around three non-negotiable constraints:

1. **Zero fragile DOM maintenance** when AI web providers redesign their UIs.
2. **Zero native C++ build dependencies** (`node-gyp` / `node-pty` free) so installation never fails on Windows, macOS, or Linux.
3. **Hardened local-first security** that prevents arbitrary websites from reaching your local shell.

---

## 1. Stateful Managed Process Engine (Why Not `node-pty` or Persistent Pipe Shells?)

Most terminal bridges make one of two mistakes:
- **Mistake A (`node-pty`):** Requires native compilation (`node-gyp`, Python, Visual Studio C++ Build Tools on Windows, Xcode CLI on macOS). A huge percentage of users hit install errors before running a single command.
- **Mistake B (Single persistent shell over `stdin`/`stdout` with sentinel markers):** Deadlocks permanently whenever a command has an unclosed quote, enters an interactive sub-prompt, or omits a trailing newline; `stdout` and `stderr` also race against sentinel lines.

**TermLink's Solution — Managed Process + Side-Channel CWD Persistence:**
- Every command executes in a dedicated managed child process:
  - **100% deterministic exit codes** (`child.on('close')`).
  - **Clean `stdout`/`stderr` separation** and chunk-by-chunk live streaming.
  - **Reliable process-tree cancellation** (`taskkill /PID <pid> /T /F` on Windows; detached process group `SIGTERM` -> `SIGKILL` on POSIX).
  - **Immediate `stdin.end()`** so accidental interactive prompts fail fast instead of hanging forever.
- **Zero-pollution CWD persistence:**
  - On **POSIX**, a lightweight `trap ... EXIT` writes `pwd` to a per-run temp file after capturing `$?`, then exits with the original exit code.
  - On **Windows PowerShell**, commands are invoked via `-EncodedCommand` (UTF-16LE Base64, eliminating all `cmd.exe` escaping bugs) with `-OutputFormat Text` and `$ProgressPreference = 'SilentlyContinue'` (preventing PowerShell 5.1 CLIXML pollution on `stderr`), capturing `(Get-Location).Path` to the temp file before exiting with the true exit code.
  - The temp file is read into the session's `cwd` and immediately deleted. `stdout` stays 100% untouched.

---

## 2. Unbreakable Universal Browser Layer

### Why Markdown Fenced Blocks Instead of XML Tags?
Many web AI interfaces sanitize or swallow unknown XML/HTML tags (such as `<run>` or `<tool_call>`). **No web AI strips standard Markdown fenced code blocks.**

TermLink supports dual detection:
1. Fence language tags (`termlink:run`, `termlink:read`, `termlink:write`, or standard `bash`/`sh`/`powershell`/`cmd`).
2. First-line inline directives (`# termlink:run`, `# termlink:read path`, `# termlink:write path="..."`), so even if a web UI strips custom fence metadata after the language name, TermLink still parses the action cleanly.

### Shadow DOM Isolation
Every inline command bar and collapsible output drawer injected into ChatGPT/Claude/Gemini lives inside an isolated **Shadow DOM** root inserted *adjacent* to `<pre>` (`insertAdjacentElement('afterend', ...)`). This guarantees:
- Host site CSS/Tailwind resets never break TermLink's UI.
- TermLink never mutates the inner DOM of `<pre><code>` while React/Lit/Angular is streaming tokens.

### Stream-Completion Stability Detector
In Agent Mode, TermLink never fires a command mid-stream:
1. Tracks DOM text mutation timestamps per code block.
2. Verifies the page is not actively streaming (`isPageStreaming()`).
3. Waits for a `950ms` quiet window after the last token arrives.
4. Deduplicates every block with a deterministic 64-bit hash (`computeBlockId`) so React re-renders never double-execute commands.
5. Enforces a configurable autonomous turn circuit breaker (`maxAutoSteps`) that resets whenever the human sends a message.

---

## 3. Security Model

- **Loopback-only binding:** The local server listens exclusively on `127.0.0.1` — never `0.0.0.0`.
- **Cross-Site WebSocket Hijacking (CSWSH) protection:** Every WebSocket HTTP upgrade validates the `Origin` header, rejecting arbitrary websites with `403 Forbidden` and permitting only `chrome-extension://`, `moz-extension://`, and the exact loopback console origin.
- **Constant-time authentication:** Pairing tokens (`tl_<48 hex chars>`) are stored with `0600` permissions in `~/.termlink/config.json` and validated via `crypto.timingSafeEqual`.
- **Workspace boundary:** `termlink:read` and `termlink:write` reject path traversal outside the workspace root unless the user explicitly opts in with `--allow-outside-cwd`.
- **Transparent safety classification:** Commands are deterministically classified into `read-only`, `mutating`, and `destructive` to power `ask` and `safe-auto` modes.
