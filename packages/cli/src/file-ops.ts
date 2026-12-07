import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  applyPatchHunks,
  type ContextSnapshot,
  type PatchAction,
  type ReadAction,
  type WriteAction
} from '@termlink/protocol';

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.output',
  '.svelte-kit',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.turbo',
  '.cache',
  '.idea',
  '.vscode'
]);

export interface FileCheckpoint {
  path: string;
  resolvedPath: string;
  existed: boolean;
  previousContent: string | null;
  actionKind: 'write' | 'patch';
  timestamp: number;
}

export interface FileOpOutcome {
  status: 'success' | 'error';
  output: string;
  durationMs: number;
  checkpoint?: FileCheckpoint;
}

/**
 * Resolves a target file path relative to the active session `cwd` and enforces
 * the workspace boundary unless `allowOutsideCwd` is explicitly enabled.
 */
export function resolveSafePath(
  targetPath: string,
  sessionCwd: string,
  workspaceRoot: string,
  allowOutsideCwd: boolean
): { ok: true; resolved: string } | { ok: false; error: string } {
  const resolved = path.resolve(sessionCwd, targetPath);

  if (!allowOutsideCwd) {
    const normalizedRoot = path.resolve(workspaceRoot);
    const relative = path.relative(normalizedRoot, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      return {
        ok: false,
        error: `Path "${targetPath}" resolves outside workspace root (${normalizedRoot}). Restart TermLink with --allow-outside-cwd to permit external file access.`
      };
    }
  }

  return { ok: true, resolved };
}

export function executeReadAction(
  action: ReadAction,
  sessionCwd: string,
  workspaceRoot: string,
  allowOutsideCwd: boolean
): FileOpOutcome {
  const start = Date.now();
  const check = resolveSafePath(action.path, sessionCwd, workspaceRoot, allowOutsideCwd);
  if (!check.ok) {
    return { status: 'error', output: check.error, durationMs: Date.now() - start };
  }

  try {
    if (!fs.existsSync(check.resolved)) {
      return {
        status: 'error',
        output: `File not found: ${action.path} (${check.resolved})`,
        durationMs: Date.now() - start
      };
    }

    const stat = fs.statSync(check.resolved);
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(check.resolved).slice(0, 100);
      return {
        status: 'success',
        output: `Directory listing for ${action.path}:\n${entries.join('\n')}`,
        durationMs: Date.now() - start
      };
    }

    if (stat.size > 1_000_000) {
      return {
        status: 'error',
        output: `File is too large to read directly (${(stat.size / 1024).toFixed(1)} KB > 1000 KB limit). Use a shell command or line range instead.`,
        durationMs: Date.now() - start
      };
    }

    const buf = fs.readFileSync(check.resolved);
    // Quick binary check (NUL byte in first 8KB)
    const probeLen = Math.min(buf.length, 8192);
    for (let i = 0; i < probeLen; i++) {
      if (buf[i] === 0) {
        return {
          status: 'error',
          output: `Refusing to print binary file: ${action.path} (${stat.size} bytes)`,
          durationMs: Date.now() - start
        };
      }
    }

    const allLines = buf.toString('utf8').replace(/\r\n/g, '\n').split('\n');
    const totalLines = allLines.length;
    const startLine = Math.max(1, action.startLine ?? 1);
    const endLine = Math.min(totalLines, action.endLine ?? Math.min(totalLines, startLine + 299));

    const slice = allLines.slice(startLine - 1, endLine);
    const width = String(endLine).length;
    const numbered = slice.map((line, idx) => `${String(startLine + idx).padStart(width, ' ')} | ${line}`).join('\n');

    const footer =
      endLine < totalLines
        ? `\n\n[Showing lines ${startLine}-${endLine} of ${totalLines}. Use termlink:read ${action.path}:${endLine + 1}-${Math.min(totalLines, endLine + 300)} to read more.]`
        : '';

    return {
      status: 'success',
      output: numbered + footer,
      durationMs: Date.now() - start
    };
  } catch (err) {
    return {
      status: 'error',
      output: `Failed to read ${action.path}: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - start
    };
  }
}

export function executeWriteAction(
  action: WriteAction,
  sessionCwd: string,
  workspaceRoot: string,
  allowOutsideCwd: boolean
): FileOpOutcome {
  const start = Date.now();
  const check = resolveSafePath(action.path, sessionCwd, workspaceRoot, allowOutsideCwd);
  if (!check.ok) {
    return { status: 'error', output: check.error, durationMs: Date.now() - start };
  }

  try {
    const existed = fs.existsSync(check.resolved);
    const previousContent = existed ? fs.readFileSync(check.resolved, 'utf8') : null;
    fs.mkdirSync(path.dirname(check.resolved), { recursive: true });
    fs.writeFileSync(check.resolved, action.content, 'utf8');
    const lines = action.content.split('\n').length;
    const bytes = Buffer.byteLength(action.content, 'utf8');
    return {
      status: 'success',
      output: `${existed ? 'Updated' : 'Created'} ${action.path} (${lines} lines, ${bytes} bytes)`,
      durationMs: Date.now() - start,
      checkpoint: {
        path: action.path,
        resolvedPath: check.resolved,
        existed,
        previousContent,
        actionKind: 'write',
        timestamp: Date.now()
      }
    };
  } catch (err) {
    return {
      status: 'error',
      output: `Failed to write ${action.path}: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - start
    };
  }
}

export function executePatchAction(
  action: PatchAction,
  sessionCwd: string,
  workspaceRoot: string,
  allowOutsideCwd: boolean
): FileOpOutcome {
  const start = Date.now();
  const check = resolveSafePath(action.path, sessionCwd, workspaceRoot, allowOutsideCwd);
  if (!check.ok) {
    return { status: 'error', output: check.error, durationMs: Date.now() - start };
  }

  try {
    if (!fs.existsSync(check.resolved)) {
      return {
        status: 'error',
        output: `Cannot patch missing file: ${action.path}. Use termlink:write to create new files.`,
        durationMs: Date.now() - start
      };
    }

    const previousContent = fs.readFileSync(check.resolved, 'utf8');
    const applied = applyPatchHunks(previousContent, action.hunks);
    if (!applied.ok) {
      return {
        status: 'error',
        output: `Patch failed on ${action.path}: ${applied.error}`,
        durationMs: Date.now() - start
      };
    }

    fs.writeFileSync(check.resolved, applied.content, 'utf8');
    return {
      status: 'success',
      output: `Patched ${action.path} (${applied.appliedHunks} hunk${applied.appliedHunks === 1 ? '' : 's'}, +${applied.addedLines}/-${applied.removedLines} lines)`,
      durationMs: Date.now() - start,
      checkpoint: {
        path: action.path,
        resolvedPath: check.resolved,
        existed: true,
        previousContent,
        actionKind: 'patch',
        timestamp: Date.now()
      }
    };
  } catch (err) {
    return {
      status: 'error',
      output: `Failed to patch ${action.path}: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - start
    };
  }
}

export function restoreFileCheckpoint(cp: FileCheckpoint): { ok: boolean; message: string } {
  try {
    if (cp.existed && cp.previousContent !== null) {
      fs.mkdirSync(path.dirname(cp.resolvedPath), { recursive: true });
      fs.writeFileSync(cp.resolvedPath, cp.previousContent, 'utf8');
      return { ok: true, message: `Restored ${cp.path} to previous content.` };
    }
    if (fs.existsSync(cp.resolvedPath)) {
      fs.unlinkSync(cp.resolvedPath);
    }
    return { ok: true, message: `Removed newly created file ${cp.path}.` };
  } catch (err) {
    return {
      ok: false,
      message: `Undo failed for ${cp.path}: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

function buildDirectoryTree(rootDir: string, maxDepth = 4, maxEntries = 150): string {
  const lines: string[] = [];
  let count = 0;
  let truncated = false;

  const walk = (dir: string, prefix: string, depth: number) => {
    if (depth > maxDepth || count >= maxEntries) {
      truncated = true;
      return;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    entries = entries
      .filter((e) => !IGNORED_DIRS.has(e.name))
      .sort((a, b) => {
        if (a.isDirectory() && !b.isDirectory()) return -1;
        if (!a.isDirectory() && b.isDirectory()) return 1;
        return a.name.localeCompare(b.name);
      });

    for (let i = 0; i < entries.length; i++) {
      if (count >= maxEntries) {
        truncated = true;
        return;
      }
      const entry = entries[i]!;
      const isLast = i === entries.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');
      lines.push(`${prefix}${connector}${entry.name}${entry.isDirectory() ? '/' : ''}`);
      count++;
      if (entry.isDirectory() && depth < maxDepth) {
        walk(path.join(dir, entry.name), nextPrefix, depth + 1);
      }
    }
  };

  lines.push(`${path.basename(rootDir)}/`);
  walk(rootDir, '', 1);
  if (truncated) {
    lines.push('... (tree truncated for brevity)');
  }
  return lines.join('\n');
}

export async function collectContextSnapshot(cwd: string): Promise<ContextSnapshot> {
  const tree = buildDirectoryTree(cwd);
  let gitBranch: string | null = null;
  let gitStatus: string | null = null;

  try {
    const branchRes = await execFileAsync('git', ['branch', '--show-current'], { cwd, timeout: 3000 });
    gitBranch = branchRes.stdout.trim() || null;
  } catch {
    gitBranch = null;
  }

  if (gitBranch !== null) {
    try {
      const statusRes = await execFileAsync('git', ['status', '--short'], { cwd, timeout: 3000 });
      gitStatus = statusRes.stdout.trim() || '(clean working tree)';
    } catch {
      gitStatus = null;
    }
  }

  const sections = [
    `[TermLink Workspace Context]`,
    `Directory: ${cwd}`,
    gitBranch ? `Git Branch: ${gitBranch}` : null,
    gitStatus ? `Git Status:\n\`\`\`text\n${gitStatus}\n\`\`\`` : null,
    `Project Tree:\n\`\`\`text\n${tree}\n\`\`\``
  ].filter(Boolean);

  return {
    cwd,
    gitBranch,
    gitStatus,
    tree,
    formattedForAI: sections.join('\n\n')
  };
}
