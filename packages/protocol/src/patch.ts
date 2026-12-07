import type { PatchHunk } from './types.js';

/**
 * Parses one or more `<<<<<<< SEARCH ... ======= ... >>>>>>> REPLACE` hunks.
 */
export function parsePatchHunks(raw: string): PatchHunk[] {
  const normalized = raw.replace(/\r\n/g, '\n');
  const hunks: PatchHunk[] = [];
  const rx = /^<{5,}\s*SEARCH\s*\n([\s\S]*?)^={5,}\s*\n([\s\S]*?)^>{5,}\s*REPLACE\s*$/gm;

  let match: RegExpExecArray | null;
  while ((match = rx.exec(normalized)) !== null) {
    // Strip the single trailing newline immediately before the delimiter markers
    const search = (match[1] ?? '').replace(/\n$/, '');
    const replace = (match[2] ?? '').replace(/\n$/, '');
    hunks.push({ search, replace });
  }

  return hunks;
}

export interface ApplyPatchResult {
  ok: true;
  content: string;
  appliedHunks: number;
  addedLines: number;
  removedLines: number;
}

export interface ApplyPatchError {
  ok: false;
  error: string;
  failedHunkIndex: number;
}

/**
 * Applies all SEARCH/REPLACE hunks atomically.
 * If any hunk fails to match, returns an error without mutating the file.
 */
export function applyPatchHunks(
  originalContent: string,
  hunks: PatchHunk[]
): ApplyPatchResult | ApplyPatchError {
  if (hunks.length === 0) {
    return {
      ok: false,
      error: 'No valid SEARCH/REPLACE hunks found in patch.',
      failedHunkIndex: 0
    };
  }

  const useCrlf = originalContent.includes('\r\n');
  let working = originalContent.replace(/\r\n/g, '\n');
  let addedLines = 0;
  let removedLines = 0;

  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i]!;
    if (!hunk.search) {
      return {
        ok: false,
        error: `Hunk #${i + 1} has an empty SEARCH block.`,
        failedHunkIndex: i
      };
    }

    const firstIdx = working.indexOf(hunk.search);
    if (firstIdx === -1) {
      return {
        ok: false,
        error: `Hunk #${i + 1} SEARCH block was not found in target file. Read the file first to verify exact lines.`,
        failedHunkIndex: i
      };
    }

    const secondIdx = working.indexOf(hunk.search, firstIdx + hunk.search.length);
    if (secondIdx !== -1) {
      return {
        ok: false,
        error: `Hunk #${i + 1} SEARCH block matched multiple locations. Include 1-2 surrounding lines to make it unique.`,
        failedHunkIndex: i
      };
    }

    working =
      working.slice(0, firstIdx) +
      hunk.replace +
      working.slice(firstIdx + hunk.search.length);

    const oldLineCount = hunk.search.split('\n').length;
    const newLineCount = hunk.replace ? hunk.replace.split('\n').length : 0;
    removedLines += oldLineCount;
    addedLines += newLineCount;
  }

  const finalContent = useCrlf ? working.replace(/\n/g, '\r\n') : working;
  return {
    ok: true,
    content: finalContent,
    appliedHunks: hunks.length,
    addedLines,
    removedLines
  };
}

export interface DiffPreviewLine {
  type: 'header' | 'removed' | 'added';
  text: string;
}

/**
 * Generates structured diff lines for UI preview cards (colored red/green hunks).
 */
export function buildPatchDiffLines(hunks: PatchHunk[]): DiffPreviewLine[] {
  const lines: DiffPreviewLine[] = [];
  hunks.forEach((hunk, idx) => {
    lines.push({ type: 'header', text: `@@ Hunk #${idx + 1} @@` });
    for (const l of hunk.search.split('\n')) {
      lines.push({ type: 'removed', text: `- ${l}` });
    }
    if (hunk.replace.length > 0) {
      for (const l of hunk.replace.split('\n')) {
        lines.push({ type: 'added', text: `+ ${l}` });
      }
    }
  });
  return lines;
}
