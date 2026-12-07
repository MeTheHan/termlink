import type { ExecutionMode, SafetyLevel, TermLinkAction } from './types.js';

export interface SafetyAssessment {
  level: SafetyLevel;
  reason: string;
}

const DESTRUCTIVE_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|--recursive\s+--force)\b/i, reason: 'Recursive forced deletion (rm -rf)' },
  { pattern: /\bRemove-Item\b.*(-Recurse|-Force)/i, reason: 'PowerShell recursive/forced item removal' },
  { pattern: /\b(rmdir|rd)\s+\/s\b/i, reason: 'Recursive directory deletion (rmdir /s)' },
  { pattern: /\bdel\s+\/[a-zA-Z]*[fsq]/i, reason: 'Forced file deletion (del)' },
  { pattern: /\b(mkfs|fdisk|diskpart|format\s+[a-z]:)\b/i, reason: 'Disk formatting / partitioning command' },
  { pattern: /\bdd\s+if=/i, reason: 'Raw disk/block device write (dd)' },
  { pattern: /\bgit\s+push\s+.*(--force|-f\b)/i, reason: 'Force push to remote repository' },
  { pattern: /\bgit\s+reset\s+--hard\b/i, reason: 'Hard git reset (discards uncommitted work)' },
  { pattern: /\bgit\s+clean\s+-[a-zA-Z]*f/i, reason: 'Git clean removes untracked files permanently' },
  { pattern: /\bchmod\s+-R\s+777\b/i, reason: 'Overly permissive recursive chmod 777' },
  { pattern: /\b(shutdown|reboot|halt|poweroff|Stop-Computer|Restart-Computer)\b/i, reason: 'System power/reboot command' },
  { pattern: /\b(curl|wget|iwr|Invoke-WebRequest)\b.*\|\s*(sh|bash|zsh|pwsh|powershell|iex|Invoke-Expression)\b/i, reason: 'Piping remote script directly into shell' },
  { pattern: /\bDROP\s+(DATABASE|TABLE|SCHEMA)\b/i, reason: 'Destructive SQL DROP statement' }
];

const READ_ONLY_SINGLE_COMMANDS = new Set([
  'ls',
  'dir',
  'pwd',
  'whoami',
  'id',
  'hostname',
  'uname',
  'date',
  'uptime',
  'cat',
  'type',
  'head',
  'tail',
  'less',
  'more',
  'wc',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'ag',
  'ack',
  'fd',
  'find',
  'tree',
  'stat',
  'file',
  'which',
  'where',
  'whereis',
  'echo',
  'printf',
  'env',
  'printenv',
  'ps',
  'df',
  'du',
  'free',
  'sort',
  'uniq',
  'cut',
  'tr',
  'jq',
  'Get-Location',
  'Get-ChildItem',
  'Get-Content',
  'Get-Item',
  'Get-Process',
  'Get-Date',
  'Select-String',
  'Test-Path',
  'Measure-Object',
  'gci',
  'gl',
  'gc'
]);

const READ_ONLY_COMPOUND_PATTERNS: RegExp[] = [
  /^git\s+(status|log|diff|show|branch(\s+-[arv]+)?|tag(\s+-l)?|rev-parse|remote\s+-v|ls-files|blame|describe)\b/i,
  /^(node|npm|npx|pnpm|yarn|python|python3|pip|go|cargo|rustc|java|dotnet|git|docker|kubectl|gh)\s+(-v|--version|version)\b/i,
  /^(npm|pnpm|yarn)\s+(test|run\s+test|run\s+typecheck|run\s+lint|ls|list|outdated)\b/i,
  /^(npx\s+)?(vitest|jest|pytest|mocha)\b/i,
  /^cargo\s+(test|check|clippy)\b/i,
  /^go\s+(test|vet|version|env)\b/i,
  /^tsc\b.*--noEmit\b/i,
  /^docker\s+(ps|images|logs|inspect|version|info)\b/i,
  /^cd\s+\S+$/i
];

/**
 * Splits a shell command into pipeline/chain segments to inspect each subcommand.
 */
function splitShellSegments(command: string): string[] {
  return command
    .split(/(?:&&|\|\||;|\||\r?\n)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('#'));
}

function isSegmentReadOnly(segment: string): boolean {
  // Any output redirection or command substitution mutates state or can execute arbitrary code
  if (/(?:^|[^0-9])>>?|\$\(|`/.test(segment)) {
    return false;
  }

  for (const rx of READ_ONLY_COMPOUND_PATTERNS) {
    if (rx.test(segment)) return true;
  }

  // Strip leading env assignments like `FOO=bar ls -la`
  const cleaned = segment.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/, '').trim();
  const firstToken = cleaned.split(/\s+/)[0] ?? '';

  // `find` with `-exec` or `-delete` is NOT read-only
  if (firstToken === 'find' && /\s-(exec|execdir|delete|ok)\b/.test(cleaned)) {
    return false;
  }

  return READ_ONLY_SINGLE_COMMANDS.has(firstToken);
}

/**
 * Classifies a shell command or file action into `read-only`, `mutating`, or `destructive`.
 */
export function assessActionSafety(action: TermLinkAction): SafetyAssessment {
  if (action.kind === 'read') {
    return { level: 'read-only', reason: `Read file: ${action.path}` };
  }

  if (action.kind === 'write') {
    return { level: 'mutating', reason: `Write file: ${action.path}` };
  }

  if (action.kind === 'patch') {
    return {
      level: 'mutating',
      reason: `Patch file: ${action.path} (${action.hunks.length} hunk${action.hunks.length === 1 ? '' : 's'})`
    };
  }

  const cmd = action.command.trim();
  if (!cmd) {
    return { level: 'read-only', reason: 'Empty command' };
  }

  for (const rule of DESTRUCTIVE_PATTERNS) {
    if (rule.pattern.test(cmd)) {
      return { level: 'destructive', reason: rule.reason };
    }
  }

  const segments = splitShellSegments(cmd);
  if (segments.length > 0 && segments.every(isSegmentReadOnly)) {
    return { level: 'read-only', reason: 'Read-only inspection / test command' };
  }

  return { level: 'mutating', reason: 'Command may modify local files or system state' };
}

/**
 * Determines whether an action should execute automatically under the active execution mode.
 */
export function shouldAutoApprove(action: TermLinkAction, mode: ExecutionMode): boolean {
  if (mode === 'ask') return false;
  if (mode === 'full-auto') return true;
  // safe-auto: only read-only actions execute automatically
  const assessment = assessActionSafety(action);
  return assessment.level === 'read-only';
}
