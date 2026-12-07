<div align="center">

# ⚡ TermLink

**Turn any browser AI into a full-powered local terminal & coding agent — with zero API keys.**

[![npm version](https://img.shields.io/npm/v/termlink-ai?color=10b981)](https://www.npmjs.com/package/termlink-ai)
[![npm downloads](https://img.shields.io/npm/dm/termlink-ai?color=06b6d4)](https://www.npmjs.com/package/termlink-ai)
[![CI](https://github.com/MeTheHan/termlink/actions/workflows/ci.yml/badge.svg)](https://github.com/MeTheHan/termlink/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](LICENSE)
[![Zero Native Deps](https://img.shields.io/badge/native%20deps-zero%20(no%20node--gyp)-10b981.svg)](#architecture)

*Use your existing **ChatGPT**, **Claude**, **Gemini**, **DeepSeek**, **Grok**, **Perplexity**, **Qwen**, or **Open WebUI** tab directly against your local shell, git repository, and filesystem.*

<br/>

<img src="docs/assets/demo.svg" alt="TermLink live demo — browser AI debugging, patching, and verifying local code" width="100%" />

</div>

---

## Why TermLink?

Millions of developers already pay for **ChatGPT Plus**, **Claude Pro**, or **Gemini Advanced** — or use free web interfaces like **DeepSeek** and **Grok** — yet still pay extra API credits just to let an AI run tests, inspect files, debug build failures, or edit code locally.

Existing browser-to-terminal hacks fail in practice because they rely on fragile site-specific DOM scrapers that break every week, require painful Native Messaging registry setups or `node-pty` C++ compilation, and dump thousands of raw ANSI lines into your chat window.

**TermLink solves all of it with a clean, zero-maintenance architecture:**

- **Universal & Unbreakable:** Works on any AI web UI via Shadow DOM code-block detection, standard Markdown fenced protocol blocks, and a framework-aware universal chat input adapter (React, ProseMirror, Quill, Lexical, Slate).
- **Zero Native Compilation:** Pure TypeScript + Node.js (`node-gyp` free). Works out-of-the-box on **Windows (PowerShell/CMD)**, **macOS (zsh/bash)**, and **Linux (bash/sh)**.
- **Real Stateful Sessions:** Preserves your working directory (`cd`) across commands via a zero-stdout-pollution side channel, streams `stdout`/`stderr` in real time, and reliably kills entire process trees on Stop/Timeout.
- **Smart Output Engine & Full ANSI Colors:** Renders crisp 16-color ANSI terminal output for humans in the Chrome Side Panel, inline cards, and Local Console while stripping ANSI, collapsing `\r` progress bars, and applying **Head + Tail smart truncation** for the AI.
- **Automatic Secret Redaction Shield:** Automatically detects and masks `.env` secrets, GitHub/AWS/OpenAI/Stripe/Google tokens, private keys, and credentialed database URLs before terminal output is ever sent to cloud browser AIs.
- **Cross-Platform File Primitives & Surgical Patching:** Beyond shell execution (`termlink:run`), TermLink gives any browser AI clean `termlink:read`, `termlink:write`, and atomic **`termlink:patch`** (`SEARCH/REPLACE` hunks with colored red/green diff preview before approval).
- **1-Click Undo Checkpoints:** Every file write or patch automatically records a rollback checkpoint — click **`↩ Undo`** in the Side Panel to revert the last change instantly.
- **Multi-Tab Terminal Sessions (FIFO-Safe):** Open multiple independent terminal tabs right inside the Chrome Side Panel — commands within a tab run strictly in order (zero `cwd` races), while separate tabs run concurrently (keep `npm run dev` running in Tab 2 while your AI debugs in Tab 1).
- **Hardened Local Security:** Strictly bound to `127.0.0.1` (with automatic fallback if port `4242` is busy), protected by a cryptographic pairing token (`crypto.timingSafeEqual`) and strict WebSocket `Origin` validation to block Cross-Site WebSocket Hijacking (CSWSH). See [SECURITY.md](SECURITY.md).

---

## 30-Second Quick Start

### 1. Start the local bridge in your project directory (1 command!)

```bash
npx termlink-ai
```

*(Zero `node-gyp`, single lightweight runtime dependency, starts in under 2 seconds on Windows, macOS, and Linux.)*

You'll see a clean startup banner with your **1-Click Pairing Link**:

```text
  ⚡ TermLink v0.3.0 — Local AI Terminal Bridge
  ─────────────────────────────────────────────────────────────
  Workspace:    /Users/you/my-app
  Shell:        /bin/zsh (darwin/arm64)
  Mode:         ask | Secret Shield: ON
  Console:      http://127.0.0.1:4242/
  1-Click Pair: http://127.0.0.1:4242/pair#token=tl_...
  ─────────────────────────────────────────────────────────────
```

### 2. Load the Chrome / Edge / Brave / Arc Extension

1. Download **`termlink-extension-v0.3.0.zip`** from the [latest GitHub Release](https://github.com/MeTheHan/termlink/releases/latest) and unzip it (or build from source with `npm run build`).
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.

### 3. Pair in 1 Click & Go

1. Click the **1-Click Pair** URL printed in your terminal — the extension pairs automatically.
2. Open **ChatGPT, Claude, Gemini, DeepSeek, Grok**, or any local WebUI.
3. Click the **TermLink** icon to open the **Live Terminal Side Panel**.
4. Either:
   - **Zero-Prompt Mode:** Click `▶ Run` on any shell code block the AI generates, then click `↩ Send to AI`.
   - **Agent Mode:** Click **✨ Inject Agent Prompt** (and optionally **📎 Attach Context** for your git status & project tree) to turn the chat into a local coding agent!

---

## Supported Web AI Platforms

TermLink uses universal DOM & Markdown detection — no brittle site-specific scraping required:

| Platform | Zero-Prompt (`▶ Run`) | Agent Protocol (`run`/`read`/`write`) | Side Panel & 1-Click Context |
| --- | :---: | :---: | :---: |
| **ChatGPT** (`chatgpt.com`) | ✅ | ✅ | ✅ |
| **Claude** (`claude.ai`) | ✅ | ✅ | ✅ |
| **Google Gemini** (`gemini.google.com`) | ✅ | ✅ | ✅ |
| **Google AI Studio** (`aistudio.google.com`) | ✅ | ✅ | ✅ |
| **DeepSeek** (`chat.deepseek.com`) | ✅ | ✅ | ✅ |
| **Grok** (`grok.com` / `x.com/i/grok`) | ✅ | ✅ | ✅ |
| **Perplexity** (`perplexity.ai`) | ✅ | ✅ | ✅ |
| **Qwen / Mistral / Poe** | ✅ | ✅ | ✅ |
| **Local WebUIs** (`localhost` / `127.0.0.1`) | ✅ | ✅ | ✅ |

---

## Execution & Safety Modes

Switch anytime in the Chrome Side Panel, Local Console, or via `--mode`:

| Mode | Behavior | Best For |
| --- | --- | --- |
| **`ask`** *(default)* | Every command/write queues an approval card (with inline editing before execution). | Everyday work & full manual oversight |
| **`safe-auto`** | Read-only inspection & test commands (`git status`, `ls`, `cat`, `npm test`, `termlink:read`) run automatically; file writes & mutations ask for approval. | Fast codebase exploration & debugging |
| **`full-auto`** | Hands-free autonomous loop with a configurable max-step circuit breaker (default: 15 consecutive turns). | Rapid prototyping & trusted workflows |

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser Tab (ChatGPT / Claude / Gemini / DeepSeek)"]
    CS["Content Script<br/>Shadow DOM Cards + Stream Stability Detector"]
    SP["Chrome Side Panel<br/>Live Terminal + Approvals + 1-Click Context"]
    SW["MV3 Background Worker<br/>Persistent WS + Auto-Reconnect"]
    CS <--> SW
    SP <--> SW
  end

  subgraph Local["Local Machine (127.0.0.1:4242)"]
    WS["TermLink Bridge Daemon<br/>Origin Guard + Timing-Safe Token Auth"]
    ENG["Stateful Process Engine<br/>Managed Child Process + Side-Channel CWD"]
    FS["Cross-Platform File Primitives<br/>read / write + Workspace Boundary"]
    FMT["Smart Output Engine<br/>ANSI Strip + CR Collapse + Head/Tail Truncation"]
    UI["Built-in Local Web Console<br/>http://127.0.0.1:4242"]
    WS --> ENG --> FMT
    WS --> FS --> FMT
    WS <--> UI
  end

  SW <== "WebSocket (ws://127.0.0.1)" ==> WS
```

Read the full engineering deep-dive in [docs/architecture.md](docs/architecture.md) and the open protocol specification in [docs/protocol.md](docs/protocol.md).

---

## CLI Reference

```text
Usage: npx termlink-ai [options]

Options:
  -p, --port <number>       Loopback port to listen on (default: 4242, auto-fallbacks if busy)
  -c, --cwd <path>          Workspace root directory (default: current directory)
  -m, --mode <mode>         Approval mode: ask | safe-auto | full-auto (default: ask)
      --shell <path>        Override shell executable (e.g. bash, zsh, pwsh, powershell.exe)
      --allow-outside-cwd   Allow read/write/patch file primitives outside workspace root
      --no-redact           Disable automatic secret redaction on AI outputs
      --rotate-token        Generate a fresh pairing token
  -v, --version             Print version
  -h, --help                Show help
```

---

## Monorepo Structure

```text
termlink/
├── packages/
│   ├── protocol/      # @termlink/protocol — wire types, block parser, smart output formatter, safety classifier
│   ├── cli/           # termlink — local WebSocket bridge, stateful process engine, file ops, local web console
│   └── extension/     # @termlink/extension — Chrome/Edge/Brave/Arc MV3 extension + Side Panel
├── tests/             # Unit tests & live end-to-end WebSocket bridge integration tests
├── scripts/           # Extension zip packager for releases / Chrome Web Store
└── docs/              # Architecture deep-dive & open protocol spec
```

---

## Development & Testing

```bash
npm install
npm run typecheck
npm run build
npm test
npm run package:ext   # Builds dist/termlink-extension-v0.1.0.zip
```

---

## Contributing

Contributions, new host adapter hints, and protocol improvements are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 MeTheHan
