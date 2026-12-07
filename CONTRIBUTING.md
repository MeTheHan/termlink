# Contributing to TermLink

Thank you for your interest in contributing to **TermLink**!

## Development Setup

Requirements: **Node.js >= 18** and **npm**.

```bash
git clone https://github.com/MeTheHan/termlink.git
cd termlink
npm install
npm run build
npm test
```

## Project Layout

- `packages/protocol` — Shared TypeScript types, Markdown/code-block parser, smart output engine, safety classifier, and prompt templates.
- `packages/cli` — The local `termlink` daemon, stateful shell engine, cross-platform file operations, and built-in local web console.
- `packages/extension` — Chrome / Edge / Brave / Arc Manifest V3 extension (content script, universal editor adapter, background service worker, and Side Panel UI).
- `tests/` — Vitest unit tests and live WebSocket bridge integration tests.

## Guidelines

1. Keep runtime dependencies minimal and **never introduce native C++ addons** (`node-gyp`) into the default CLI install path.
2. Always run `npm run typecheck`, `npm run build`, and `npm test` before opening a pull request.
3. Prefer universal heuristics over brittle site-specific CSS selectors in `packages/extension/src/editor-adapter.ts`.
