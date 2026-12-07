import { redactSecrets } from './redact.js';
import type { ExecutionResult } from './types.js';

// Comprehensive ANSI / VT100 escape sequence matcher (CSI, OSC, 2-byte escapes)
const ANSI_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

/**
 * Strips ANSI color codes, cursor control codes, and OSC hyperlinks.
 */
export function stripAnsi(input: string): string {
  return input.replace(ANSI_REGEX, '');
}

/**
 * Simulates terminal carriage-return (`\r`) behavior so noisy progress bars
 * (`10%\r50%\r100%`) collapse cleanly to their final line state.
 */
export function collapseCarriageReturns(input: string): string {
  const normalized = input.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const out = lines.map((line) => {
    if (!line.includes('\r')) return line;
    const segments = line.split('\r');
    // Keep the last non-empty segment, or empty string if all empty
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      if (seg && seg.length > 0) return seg;
    }
    return '';
  });
  return out.join('\n');
}

export interface TruncateOptions {
  maxChars?: number;
  headLines?: number;
  tailLines?: number;
}

export interface TruncateResult {
  text: string;
  truncated: boolean;
  omittedLines: number;
  originalChars: number;
}

/**
 * Smart Head + Tail truncation: preserves initial context (command headers / setup)
 * AND final lines (where errors, stack traces, and test summaries actually live).
 */
export function truncateSmart(input: string, options: TruncateOptions = {}): TruncateResult {
  const maxChars = options.maxChars ?? 12_000;
  const headLines = options.headLines ?? 60;
  const tailLines = options.tailLines ?? 120;

  const originalChars = input.length;
  const lines = input.split('\n');

  if (originalChars <= maxChars && lines.length <= headLines + tailLines + 10) {
    return {
      text: input,
      truncated: false,
      omittedLines: 0,
      originalChars
    };
  }

  // First try line-based head+tail truncation
  if (lines.length > headLines + tailLines) {
    const omitted = lines.length - headLines - tailLines;
    const head = lines.slice(0, headLines).join('\n');
    const tail = lines.slice(lines.length - tailLines).join('\n');
    const candidate = `${head}\n\n[... ${omitted} lines omitted by TermLink smart truncation ...]\n\n${tail}`;
    if (candidate.length <= maxChars) {
      return {
        text: candidate,
        truncated: true,
        omittedLines: omitted,
        originalChars
      };
    }
  }

  // Character-based fallback for outputs with ultra-long lines (e.g. minified JSON/bundles)
  const headChars = Math.floor(maxChars * 0.35);
  const tailChars = Math.floor(maxChars * 0.6);
  const omittedChars = Math.max(0, originalChars - headChars - tailChars);
  const text = `${input.slice(0, headChars)}\n\n[... ${omittedChars.toLocaleString('en-US')} characters omitted by TermLink smart truncation ...]\n\n${input.slice(originalChars - tailChars)}`;
  return {
    text,
    truncated: true,
    omittedLines: Math.max(0, lines.length - 2),
    originalChars
  };
}

/**
 * Cleans terminal output for LLM consumption (strips ANSI, collapses `\r`, applies smart truncation).
 */
export function cleanOutputForAI(rawOutput: string, options?: TruncateOptions): TruncateResult {
  const cleaned = collapseCarriageReturns(stripAnsi(rawOutput)).trimEnd();
  return truncateSmart(cleaned, options);
}

export interface FormatAIOptions extends TruncateOptions {
  redactSecrets?: boolean;
}

/**
 * Formats an execution result into a compact, unambiguous Markdown message to feed back to any browser AI.
 * Applies ANSI stripping, `\r` collapse, secret redaction (enabled by default), and Head+Tail smart truncation.
 */
export function formatResultForAI(
  result: Omit<ExecutionResult, 'aiFormatted' | 'truncated'>,
  options: FormatAIOptions = {}
): { formatted: string; truncated: boolean; redactedCount: number } {
  const shouldRedact = options.redactSecrets !== false;
  const cleanedRaw = cleanOutputForAI(result.combinedOutput, options);
  const redacted = shouldRedact
    ? redactSecrets(cleanedRaw.text)
    : { text: cleanedRaw.text, redactedCount: 0 };

  const actionLabel =
    result.action.kind === 'run'
      ? `run`
      : result.action.kind === 'read'
        ? `read ${result.action.path}`
        : result.action.kind === 'patch'
          ? `patch ${result.action.path}`
          : `write ${result.action.path}`;

  const exitLabel =
    result.action.kind === 'run'
      ? `exit: ${result.exitCode ?? 'null'}`
      : `status: ${result.status}`;

  const redactNote =
    redacted.redactedCount > 0
      ? ` | ${redacted.redactedCount} secret${redacted.redactedCount === 1 ? '' : 's'} redacted`
      : '';

  const header = `[TermLink | ${actionLabel} | ${exitLabel} | cwd: ${result.cwd} | ${result.durationMs}ms${redactNote}]`;

  if (!redacted.text) {
    return {
      formatted: `${header}\n(no output)`,
      truncated: false,
      redactedCount: redacted.redactedCount
    };
  }

  // Choose a fence longer than any backtick sequence inside the output to avoid breaking Markdown
  const backtickRuns = redacted.text.match(/`{3,}/g) ?? [];
  const maxTicks = backtickRuns.reduce((max, run) => Math.max(max, run.length), 2);
  const fence = '`'.repeat(Math.max(3, maxTicks + 1));

  return {
    formatted: `${header}\n${fence}text\n${redacted.text}\n${fence}`,
    truncated: cleanedRaw.truncated,
    redactedCount: redacted.redactedCount
  };
}
