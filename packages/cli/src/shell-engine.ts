import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ShellRunOptions {
  command: string;
  cwd: string;
  shell?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
}

export interface ShellRunOutcome {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  combinedOutput: string;
  finalCwd: string;
  durationMs: number;
  killed: boolean;
  timedOut: boolean;
}

export interface RunningProcessHandle {
  kill: () => void;
  promise: Promise<ShellRunOutcome>;
}

export function detectDefaultShell(override?: string): string {
  if (override) return override;
  if (process.platform === 'win32') {
    return 'powershell.exe';
  }
  return process.env.SHELL || '/bin/bash';
}

function isPowerShell(shell: string): boolean {
  const lower = path.basename(shell).toLowerCase();
  return lower === 'powershell.exe' || lower === 'powershell' || lower === 'pwsh.exe' || lower === 'pwsh';
}

function isCmdExe(shell: string): boolean {
  const lower = path.basename(shell).toLowerCase();
  return lower === 'cmd.exe' || lower === 'cmd';
}

function escapeSingleQuotePosix(str: string): string {
  return str.replace(/'/g, `'\\''`);
}

function escapeSingleQuotePowerShell(str: string): string {
  return str.replace(/'/g, "''");
}

function killProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid) return;

  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true
      });
      killer.unref();
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
    return;
  }

  // POSIX: kill entire detached process group
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }

  setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }, 1500).unref();
}

/**
 * Executes a shell command in a managed child process while preserving stateful `cwd`
 * via a zero-stdout-pollution side-channel temp file.
 *
 * Zero native bindings (`node-gyp` free), deterministic exit codes, real-time streaming,
 * and reliable process-tree cancellation across Windows, macOS, and Linux.
 */
export function runManagedCommand(options: ShellRunOptions): RunningProcessHandle {
  const startTime = Date.now();
  const shell = detectDefaultShell(options.shell);
  const timeoutMs = options.timeoutMs ?? 120_000;
  const cwdFile = path.join(os.tmpdir(), `termlink-cwd-${crypto.randomBytes(8).toString('hex')}.txt`);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(options.env ?? {}),
    FORCE_COLOR: '1',
    TERM: 'xterm-256color',
    TERMLINK: '1'
  };

  let child: ChildProcess;

  if (process.platform === 'win32' && isPowerShell(shell)) {
    const escapedCwdFile = escapeSingleQuotePowerShell(cwdFile);
    const psScript = [
      `$ProgressPreference = 'SilentlyContinue'`,
      `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`,
      `$OutputEncoding = [System.Text.Encoding]::UTF8`,
      `$__tl_cwd_file = '${escapedCwdFile}'`,
      `$global:LASTEXITCODE = 0`,
      `$__tl_err = $false`,
      `try {`,
      options.command,
      `} catch {`,
      `  [Console]::Error.WriteLine($_.ToString())`,
      `  $__tl_err = $true`,
      `}`,
      `$__tl_last_ok = $?`,
      `$__tl_code = 0`,
      `if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { $__tl_code = [int]$LASTEXITCODE }`,
      `elseif ($__tl_err -or (-not $__tl_last_ok)) { $__tl_code = 1 }`,
      `try { [System.IO.File]::WriteAllText($__tl_cwd_file, (Get-Location).Path, [System.Text.Encoding]::UTF8) } catch {}`,
      `exit $__tl_code`
    ].join('\n');

    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    child = spawn(
      shell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-OutputFormat', 'Text', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        cwd: options.cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      }
    );
  } else if (process.platform === 'win32' && isCmdExe(shell)) {
    const cmdWrapped = `(${options.command}) & set "__tl_ec=!errorlevel!" & cd > "${cwdFile}" & exit /b !__tl_ec!`;
    child = spawn(shell, ['/v:on', '/d', '/s', '/c', cmdWrapped], {
      cwd: options.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
  } else {
    const escapedCwdFile = escapeSingleQuotePosix(cwdFile);
    const posixScript = [
      `__termlink_write_cwd() {`,
      `  __tl_ec=$?`,
      `  pwd > '${escapedCwdFile}' 2>/dev/null || true`,
      `  exit $__tl_ec`,
      `}`,
      `trap __termlink_write_cwd EXIT`,
      options.command
    ].join('\n');

    child = spawn(shell, ['-c', posixScript], {
      cwd: options.cwd,
      env,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe']
    });
  }

  // Close stdin immediately so interactive prompts fail fast instead of hanging forever
  child.stdin?.end();

  let stdout = '';
  let stderr = '';
  let combinedOutput = '';
  let killed = false;
  let timedOut = false;

  const MAX_BUFFER_BYTES = 2 * 1024 * 1024; // 2 MB in-memory safety cap per run

  const appendSafe = (current: string, chunk: string): string => {
    if (current.length >= MAX_BUFFER_BYTES) return current;
    const remaining = MAX_BUFFER_BYTES - current.length;
    return current + (chunk.length > remaining ? chunk.slice(0, remaining) : chunk);
  };

  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');

  child.stdout?.on('data', (chunk: string) => {
    stdout = appendSafe(stdout, chunk);
    combinedOutput = appendSafe(combinedOutput, chunk);
    options.onStdout?.(chunk);
  });

  child.stderr?.on('data', (chunk: string) => {
    stderr = appendSafe(stderr, chunk);
    combinedOutput = appendSafe(combinedOutput, chunk);
    options.onStderr?.(chunk);
  });

  const kill = (): void => {
    if (!killed) {
      killed = true;
      killProcessTree(child);
    }
  };

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          kill();
        }, timeoutMs)
      : null;

  const promise = new Promise<ShellRunOutcome>((resolve) => {
    const finalize = (exitCode: number | null) => {
      if (timer) clearTimeout(timer);

      let finalCwd = options.cwd;
      try {
        if (fs.existsSync(cwdFile)) {
          const captured = fs.readFileSync(cwdFile, 'utf8').replace(/^\uFEFF/, '').trim();
          if (captured && fs.existsSync(captured)) {
            finalCwd = captured;
          }
          fs.unlinkSync(cwdFile);
        }
      } catch {
        // Ignore temp file cleanup errors
      }

      resolve({
        exitCode,
        stdout,
        stderr,
        combinedOutput,
        finalCwd,
        durationMs: Date.now() - startTime,
        killed,
        timedOut
      });
    };

    child.on('error', (err) => {
      const msg = `Failed to spawn shell (${shell}): ${err.message}\n`;
      stderr = appendSafe(stderr, msg);
      combinedOutput = appendSafe(combinedOutput, msg);
      options.onStderr?.(msg);
      finalize(1);
    });

    child.on('close', (code) => {
      finalize(code);
    });
  });

  return { kill, promise };
}
