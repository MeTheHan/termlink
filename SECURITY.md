# Security Policy

## Local-First Security Architecture

TermLink bridges browser-based AI interfaces to your local shell. By design, TermLink enforces strict local boundaries:

1. **Loopback-Only Binding (`127.0.0.1`):** The local daemon never listens on `0.0.0.0` or LAN interfaces.
2. **Cross-Site WebSocket Hijacking (CSWSH) Protection:** WebSocket upgrades validate the HTTP `Origin` header and reject untrusted web origins with `403 Forbidden`.
3. **Constant-Time Token Authentication:** Pairing tokens (`tl_<48 hex chars>`) are generated via `crypto.randomBytes`, persisted with `0600` permissions in `~/.termlink/config.json`, and compared using `crypto.timingSafeEqual`.
4. **Workspace Boundary:** `termlink:read`, `termlink:write`, and `termlink:patch` block path traversal outside the active workspace root unless `--allow-outside-cwd` is explicitly passed.
5. **User-Controlled Execution Modes:** Defaults to `ask` mode (explicit human approval for every command), with opt-in `safe-auto` and `full-auto` (with circuit breaker).

## Reporting a Vulnerability

If you discover a security vulnerability in TermLink (such as Origin bypass, token leakage, or path traversal), please open a private security advisory on GitHub or report it responsibly via the repository's Security tab rather than posting exploit details publicly.
