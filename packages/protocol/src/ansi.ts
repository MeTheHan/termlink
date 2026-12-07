/**
 * Zero-dependency, XSS-safe ANSI SGR escape sequence to HTML renderer.
 * HTML entities are escaped first; only whitelisted `ansi-*` CSS classes are emitted.
 */

const FG_COLORS: Record<number, string> = {
  30: 'ansi-black',
  31: 'ansi-red',
  32: 'ansi-green',
  33: 'ansi-yellow',
  34: 'ansi-blue',
  35: 'ansi-magenta',
  36: 'ansi-cyan',
  37: 'ansi-white',
  90: 'ansi-bright-black',
  91: 'ansi-bright-red',
  92: 'ansi-bright-green',
  93: 'ansi-bright-yellow',
  94: 'ansi-bright-blue',
  95: 'ansi-bright-magenta',
  96: 'ansi-bright-cyan',
  97: 'ansi-bright-white'
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Strip non-SGR control codes (OSC, cursor moves, etc.) while keeping CSI ... m SGR codes
// eslint-disable-next-line no-control-regex
const NON_SGR_ANSI = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[[0-9;?]*[A-LN-Za-ln-z]/g;
// eslint-disable-next-line no-control-regex
const SGR_TOKEN = /\u001b\[([0-9;]*)m/g;

export function ansiToHtml(input: string): string {
  const normalized = input.replace(/\r\n/g, '\n').replace(NON_SGR_ANSI, '');
  let fgClass = '';
  let bold = false;
  let dim = false;
  let openSpan = false;

  let out = '';
  let lastIndex = 0;

  const closeCurrent = () => {
    if (openSpan) {
      out += '</span>';
      openSpan = false;
    }
  };

  const openCurrent = () => {
    const classes: string[] = [];
    if (fgClass) classes.push(fgClass);
    if (bold) classes.push('ansi-bold');
    if (dim) classes.push('ansi-dim');
    if (classes.length > 0) {
      out += `<span class="${classes.join(' ')}">`;
      openSpan = true;
    }
  };

  let match: RegExpExecArray | null;
  SGR_TOKEN.lastIndex = 0;

  while ((match = SGR_TOKEN.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(normalized.slice(lastIndex, match.index));
    }
    lastIndex = SGR_TOKEN.lastIndex;

    const codes = (match[1] ?? '')
      .split(';')
      .filter((c) => c.length > 0)
      .map((c) => Number.parseInt(c, 10));

    const effectiveCodes = codes.length === 0 ? [0] : codes;
    for (const code of effectiveCodes) {
      if (code === 0) {
        fgClass = '';
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 39) {
        fgClass = '';
      } else if (FG_COLORS[code]) {
        fgClass = FG_COLORS[code]!;
      }
    }

    closeCurrent();
    openCurrent();
  }

  if (lastIndex < normalized.length) {
    out += escapeHtml(normalized.slice(lastIndex));
  }
  closeCurrent();
  return out;
}

export const ANSI_THEME_CSS = `
.ansi-bold { font-weight: 700; }
.ansi-dim { opacity: 0.6; }
.ansi-black { color: #6e7681; }
.ansi-red { color: #f87171; }
.ansi-green { color: #34d399; }
.ansi-yellow { color: #fbbf24; }
.ansi-blue { color: #60a5fa; }
.ansi-magenta { color: #c084fc; }
.ansi-cyan { color: #22d3ee; }
.ansi-white { color: #e6edf3; }
.ansi-bright-black { color: #8b949e; }
.ansi-bright-red { color: #fca5a5; }
.ansi-bright-green { color: #6ee7b7; }
.ansi-bright-yellow { color: #fde68a; }
.ansi-bright-blue { color: #93c5fd; }
.ansi-bright-magenta { color: #d8b4fe; }
.ansi-bright-cyan { color: #67e8f9; }
.ansi-bright-white { color: #ffffff; }
`;
