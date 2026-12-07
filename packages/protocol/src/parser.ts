import { parsePatchHunks } from './patch.js';
import type { ParsedBlock, TermLinkAction } from './types.js';

const SHELL_LANGUAGES = new Set([
  'bash',
  'sh',
  'zsh',
  'shell',
  'shellsession',
  'console',
  'terminal',
  'powershell',
  'pwsh',
  'ps1',
  'cmd',
  'bat',
  'batch',
  'dos',
  'fish'
]);

/**
 * Deterministic fast FNV-1a 64-bit-like hex hash (zero dependencies, works in browser & Node).
 */
export function computeBlockId(header: string, body: string, ordinal = 0): string {
  const input = `${ordinal}\0${header.trim()}\0${body.trim()}`;
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `blk_${hex1}${hex2}`;
}

export function isShellLanguage(lang: string): boolean {
  return SHELL_LANGUAGES.has(lang.trim().toLowerCase());
}

/**
 * Extract `path="..."` or positional path from a fence info string or first line.
 */
function parsePathAndRange(raw: string): { path: string; startLine?: number; endLine?: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Match key="value" or key='value' or key=value
  const attrMatch = trimmed.match(/path\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  let rawPath = attrMatch ? (attrMatch[1] ?? attrMatch[2] ?? attrMatch[3] ?? '') : '';

  const linesAttr = trimmed.match(/lines\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  let rangeStr = linesAttr ? (linesAttr[1] ?? linesAttr[2] ?? linesAttr[3] ?? '') : '';

  if (!rawPath) {
    // Strip optional `path:` prefix
    const withoutPrefix = trimmed.replace(/^path\s*:\s*/i, '').trim();
    // Take first quoted string or whitespace token
    const quoted = withoutPrefix.match(/^"([^"]+)"|^'([^']+)'/);
    if (quoted) {
      rawPath = quoted[1] ?? quoted[2] ?? '';
    } else {
      rawPath = withoutPrefix.split(/\s+/)[0] ?? '';
    }
  }

  if (!rawPath) return null;

  // Support inline range like `src/app.ts:10-80` (careful with Windows drive letters like C:\foo)
  let startLine: number | undefined;
  let endLine: number | undefined;

  const colonRange = rawPath.match(/^(.+):(\d+)(?:-(\d+))?$/);
  if (colonRange && colonRange[1] && !/^[a-zA-Z]$/.test(colonRange[1])) {
    rawPath = colonRange[1];
    startLine = Number.parseInt(colonRange[2] ?? '', 10);
    if (colonRange[3]) {
      endLine = Number.parseInt(colonRange[3], 10);
    }
  } else if (rangeStr) {
    const m = rangeStr.match(/^(\d+)(?:-(\d+))?$/);
    if (m && m[1]) {
      startLine = Number.parseInt(m[1], 10);
      if (m[2]) endLine = Number.parseInt(m[2], 10);
    }
  }

  return { path: rawPath.trim(), startLine, endLine };
}

/**
 * Parse a single code block given its language/info header (e.g. `termlink:run`, `termlink:write path="a.ts"`, `bash`)
 * and its text content.
 *
 * Also handles LLMs that put `termlink:write` as the fence language and `path: src/foo.ts` on the first line,
 * or UIs (like ChatGPT/Gemini) that strip everything after the first token of a fence header!
 */
export function parseCodeBlock(
  headerHint: string,
  body: string,
  ordinal = 0
): ParsedBlock | null {
  const cleanHeader = headerHint.replace(/^language-/i, '').trim();
  const normalizedBody = body.replace(/\r\n/g, '\n');
  const trimmedBody = normalizedBody.trim();

  if (!trimmedBody) return null;

  // 1. Check explicit TermLink protocol headers
  // Examples: "termlink", "termlink:run", "termlink:read", "termlink:write path=\"foo.ts\"", "termlink:patch path=\"foo.ts\""
  const protoMatch = cleanHeader.match(/^termlink(?::(run|read|write|patch))?(?:\s+(.*))?$/i);
  if (protoMatch) {
    const subKind = (protoMatch[1] ?? 'run').toLowerCase() as 'run' | 'read' | 'write' | 'patch';
    let restHeader = (protoMatch[2] ?? '').trim();
    let effectiveBody = normalizedBody;

    // Strip optional redundant inline directive on line 1 (used for UIs that hide custom fence tags)
    const bodyLines = normalizedBody.split('\n');
    const line0 = (bodyLines[0] ?? '').trim();
    const redundantDirective = line0.match(/^#\s*termlink:(run|read|write|patch)(?:\s+(.*))?$/i);
    if (redundantDirective && (redundantDirective[1] ?? '').toLowerCase() === subKind) {
      if (!restHeader && redundantDirective[2]) {
        restHeader = redundantDirective[2].trim();
      }
      effectiveBody = bodyLines.slice(1).join('\n');
    }

    if (subKind === 'run') {
      const cmd = effectiveBody.trim();
      if (!cmd) return null;
      const action: TermLinkAction = {
        kind: 'run',
        command: cmd,
        language: cleanHeader
      };
      return {
        blockId: computeBlockId(cleanHeader, cmd, ordinal),
        action,
        isProtocolBlock: true,
        language: 'termlink:run',
        rawHeader: cleanHeader
      };
    }

    if (subKind === 'read') {
      const parsed = parsePathAndRange(restHeader) ?? parsePathAndRange(effectiveBody.trim().split('\n')[0] ?? '');
      if (!parsed) return null;
      const action: TermLinkAction = {
        kind: 'read',
        path: parsed.path,
        startLine: parsed.startLine,
        endLine: parsed.endLine
      };
      return {
        blockId: computeBlockId(cleanHeader, `${parsed.path}:${parsed.startLine ?? ''}-${parsed.endLine ?? ''}`, ordinal),
        action,
        isProtocolBlock: true,
        language: 'termlink:read',
        rawHeader: cleanHeader
      };
    }

    if (subKind === 'write') {
      let targetPath = parsePathAndRange(restHeader)?.path;
      let fileContent = effectiveBody;

      // Fallback: many web UIs strip fence metadata after the language name,
      // so the AI puts `path: src/file.ts` or `// termlink-path: src/file.ts` on line 1.
      if (!targetPath) {
        const lines = effectiveBody.split('\n');
        const firstLine = (lines[0] ?? '').trim();
        const firstLineMatch = firstLine.match(
          /^(?:\/\/\s*|#\s*|<!--\s*)?(?:termlink-)?path\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))(?:\s*-->)?$/i
        );
        if (firstLineMatch) {
          targetPath = (firstLineMatch[1] ?? firstLineMatch[2] ?? firstLineMatch[3] ?? '').trim();
          fileContent = lines.slice(1).join('\n');
        }
      }

      if (!targetPath) return null;

      const action: TermLinkAction = {
        kind: 'write',
        path: targetPath,
        content: fileContent
      };
      return {
        blockId: computeBlockId(cleanHeader, `${targetPath}\0${fileContent}`, ordinal),
        action,
        isProtocolBlock: true,
        language: 'termlink:write',
        rawHeader: cleanHeader
      };
    }

    if (subKind === 'patch') {
      let targetPath = parsePathAndRange(restHeader)?.path;
      let patchBody = effectiveBody;

      if (!targetPath) {
        const lines = effectiveBody.split('\n');
        const firstLine = (lines[0] ?? '').trim();
        const firstLineMatch = firstLine.match(
          /^(?:\/\/\s*|#\s*|<!--\s*)?(?:termlink-)?path\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))(?:\s*-->)?$/i
        );
        if (firstLineMatch) {
          targetPath = (firstLineMatch[1] ?? firstLineMatch[2] ?? firstLineMatch[3] ?? '').trim();
          patchBody = lines.slice(1).join('\n');
        }
      }

      const hunks = parsePatchHunks(patchBody);
      if (!targetPath || hunks.length === 0) return null;

      const action: TermLinkAction = {
        kind: 'patch',
        path: targetPath,
        hunks,
        rawPatch: patchBody.trim()
      };
      return {
        blockId: computeBlockId(cleanHeader, `${targetPath}\0${patchBody.trim()}`, ordinal),
        action,
        isProtocolBlock: true,
        language: 'termlink:patch',
        rawHeader: cleanHeader
      };
    }
  }

  // 2. Fallback: detect inline TermLink header directive inside ANY code block
  // (Useful when a web AI UI completely hides the custom language tag like `termlink:run`!)
  const lines = normalizedBody.split('\n');
  const firstLine = (lines[0] ?? '').trim();
  const inlineDirective = firstLine.match(/^#\s*termlink:(run|read|write|patch)(?:\s+(.*))?$/i);
  if (inlineDirective) {
    const subKind = (inlineDirective[1] ?? 'run').toLowerCase();
    const rest = (inlineDirective[2] ?? '').trim();
    const remainingBody = lines.slice(1).join('\n');
    return parseCodeBlock(`termlink:${subKind}${rest ? ' ' + rest : ''}`, remainingBody, ordinal);
  }

  // 3. Standard shell code block (Zero-Prompt Mode)
  const primaryLang = cleanHeader.split(/\s+/)[0]?.toLowerCase() ?? '';
  if (isShellLanguage(primaryLang)) {
    return {
      blockId: computeBlockId(primaryLang, trimmedBody, ordinal),
      action: {
        kind: 'run',
        command: trimmedBody,
        language: primaryLang
      },
      isProtocolBlock: false,
      language: primaryLang,
      rawHeader: cleanHeader
    };
  }

  return null;
}

/**
 * Parse all Markdown fenced code blocks from raw text (useful for testing & CLI/non-DOM parsing).
 */
export function parseMarkdownBlocks(markdown: string): ParsedBlock[] {
  const results: ParsedBlock[] = [];
  const fenceRegex = /^(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^\1\s*$/gm;
  let match: RegExpExecArray | null;
  let ordinal = 0;

  while ((match = fenceRegex.exec(markdown)) !== null) {
    const header = (match[2] ?? '').trim();
    const body = match[3] ?? '';
    const parsed = parseCodeBlock(header, body, ordinal);
    if (parsed) {
      results.push(parsed);
      ordinal++;
    }
  }

  return results;
}
