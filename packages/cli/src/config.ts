import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_PORT, PROTOCOL_VERSION, type ExecutionMode } from '@termlink/protocol';

export interface PersistedConfig {
  token: string;
  port: number;
  mode: ExecutionMode;
}

export interface CliOptions {
  port: number;
  explicitPort: boolean;
  cwd: string;
  mode: ExecutionMode;
  token: string;
  shell?: string;
  allowOutsideCwd: boolean;
  redactSecrets: boolean;
  rotateToken: boolean;
  showHelp: boolean;
  showVersion: boolean;
}

export function getConfigDir(): string {
  return path.join(os.homedir(), '.termlink');
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json');
}

export function generateToken(): string {
  return `tl_${crypto.randomBytes(24).toString('hex')}`;
}

export function loadOrCreateConfig(rotateToken = false): PersistedConfig {
  const configDir = getConfigDir();
  const configPath = getConfigPath();

  let existing: Partial<PersistedConfig> = {};
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8');
      existing = JSON.parse(raw) as Partial<PersistedConfig>;
    } catch {
      existing = {};
    }
  }

  const config: PersistedConfig = {
    token: rotateToken || !existing.token ? generateToken() : existing.token,
    port: typeof existing.port === 'number' && existing.port > 0 ? existing.port : DEFAULT_PORT,
    mode:
      existing.mode === 'ask' || existing.mode === 'safe-auto' || existing.mode === 'full-auto'
        ? existing.mode
        : 'ask'
  };

  try {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600
    });
  } catch {
    // Non-fatal if home dir is read-only; run with in-memory config
  }

  return config;
}

export function parseCliArgs(argv: string[]): CliOptions {
  let port: number | undefined;
  let explicitPort = false;
  let cwd = process.cwd();
  let mode: ExecutionMode | undefined;
  let shell: string | undefined;
  let allowOutsideCwd = false;
  let redactSecrets = true;
  let rotateToken = false;
  let showHelp = false;
  let showVersion = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      showHelp = true;
    } else if (arg === '--version' || arg === '-v') {
      showVersion = true;
    } else if (arg === '--rotate-token') {
      rotateToken = true;
    } else if (arg === '--allow-outside-cwd') {
      allowOutsideCwd = true;
    } else if (arg === '--no-redact') {
      redactSecrets = false;
    } else if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i] ?? '', 10);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 65535) {
        port = parsed;
        explicitPort = true;
      }
    } else if ((arg === '--cwd' || arg === '-c') && argv[i + 1]) {
      cwd = path.resolve(argv[++i] ?? process.cwd());
    } else if ((arg === '--mode' || arg === '-m') && argv[i + 1]) {
      const m = argv[++i];
      if (m === 'ask' || m === 'safe-auto' || m === 'full-auto') {
        mode = m;
      }
    } else if (arg === '--shell' && argv[i + 1]) {
      shell = argv[++i];
    }
  }

  const persisted = loadOrCreateConfig(rotateToken);

  return {
    port: port ?? persisted.port,
    explicitPort,
    cwd,
    mode: mode ?? persisted.mode,
    token: persisted.token,
    shell,
    allowOutsideCwd,
    redactSecrets,
    rotateToken,
    showHelp,
    showVersion
  };
}

export function formatHelpText(): string {
  return `
TermLink v${PROTOCOL_VERSION} — Turn any browser AI into a local terminal & coding agent.

Usage:
  npx termlink-ai [options]

Options:
  -p, --port <number>       Loopback port to listen on (default: ${DEFAULT_PORT}, auto-fallbacks if busy)
  -c, --cwd <path>          Workspace root directory (default: current directory)
  -m, --mode <mode>         Approval mode: ask | safe-auto | full-auto (default: ask)
      --shell <path>        Override shell executable (e.g. bash, zsh, pwsh, powershell.exe)
      --allow-outside-cwd   Allow read/write/patch file primitives outside workspace root
      --no-redact           Disable automatic secret redaction on AI outputs
      --rotate-token        Generate a fresh pairing token
  -v, --version             Print version
  -h, --help                Show this help message

Examples:
  npx termlink-ai
  npx termlink-ai --cwd ./my-project --mode safe-auto
  npx termlink-ai --port 5050 --rotate-token
`.trim();
}
