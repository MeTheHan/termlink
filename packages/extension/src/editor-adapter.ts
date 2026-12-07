/**
 * Universal Chat Editor Adapter (Tier 1 Universal Heuristics + Tier 2 Lightweight Host Hints).
 *
 * Designed to survive frontend redesigns on ChatGPT, Claude, Gemini, DeepSeek, Grok,
 * Perplexity, Poe, Qwen, AI Studio, Open WebUI, and any future web AI without maintenance.
 */

interface HostHint {
  hostPattern: RegExp;
  editorSelectors: string[];
  submitSelectors: string[];
  stopSelectors: string[];
}

const HOST_HINTS: HostHint[] = [
  {
    hostPattern: /(chatgpt\.com|chat\.openai\.com)$/i,
    editorSelectors: ['#prompt-textarea', 'div[contenteditable="true"][id="prompt-textarea"]'],
    submitSelectors: ['button[data-testid="send-button"]', 'button[aria-label*="Send" i]'],
    stopSelectors: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop" i]']
  },
  {
    hostPattern: /claude\.ai$/i,
    editorSelectors: ['div.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]'],
    submitSelectors: ['button[aria-label*="Send" i]'],
    stopSelectors: ['button[aria-label*="Stop" i]']
  },
  {
    hostPattern: /gemini\.google\.com$/i,
    editorSelectors: ['.ql-editor[contenteditable="true"]', 'rich-textarea [contenteditable="true"]'],
    submitSelectors: ['button.send-button', 'button[aria-label*="Send" i]'],
    stopSelectors: ['button[aria-label*="Stop" i]']
  },
  {
    hostPattern: /deepseek\.com$/i,
    editorSelectors: ['textarea#chat-input', 'textarea'],
    submitSelectors: ['div[role="button"][aria-disabled="false"]', 'button[type="submit"]'],
    stopSelectors: ['[aria-label*="Stop" i]']
  },
  {
    hostPattern: /(grok\.com|x\.com)$/i,
    editorSelectors: ['textarea', '[contenteditable="true"][role="textbox"]'],
    submitSelectors: ['button[aria-label*="Submit" i]', 'button[aria-label*="Send" i]', 'button[type="submit"]'],
    stopSelectors: ['button[aria-label*="Stop" i]']
  }
];

function isVisible(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 20 && rect.height > 12;
}

function getCurrentHostHint(): HostHint | undefined {
  const host = window.location.hostname;
  return HOST_HINTS.find((h) => h.hostPattern.test(host));
}

export function findChatEditor(): HTMLElement | null {
  const hint = getCurrentHostHint();
  if (hint) {
    for (const sel of hint.editorSelectors) {
      const el = document.querySelector(sel);
      if (el && isVisible(el)) return el;
    }
  }

  // Tier 1 Universal Heuristic: score all visible editable inputs, favoring bottom-half large chat boxes
  const candidates = Array.from(
    document.querySelectorAll(
      'textarea:not([disabled]):not([readonly]), [contenteditable="true"][role="textbox"], [contenteditable="true"]'
    )
  ).filter(isVisible);

  if (candidates.length === 0) return null;

  const viewportH = window.innerHeight || 800;
  let best: HTMLElement | null = null;
  let bestScore = -Infinity;

  for (const el of candidates) {
    // Ignore tiny search inputs or our own shadow DOM
    if (el.closest('[data-termlink-root]')) continue;
    const rect = el.getBoundingClientRect();
    let score = rect.width * 0.4 + Math.min(rect.height, 220);
    // Prefer elements in the bottom half of the screen (where chat inputs live)
    if (rect.top > viewportH * 0.45) score += 300;
    if (el.getAttribute('role') === 'textbox') score += 120;
    if (el.tagName === 'TEXTAREA') score += 60;
    if (document.activeElement === el) score += 150;

    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

function findSubmitButton(editor: HTMLElement): HTMLElement | null {
  const hint = getCurrentHostHint();
  if (hint) {
    for (const sel of hint.submitSelectors) {
      const btn = document.querySelector(sel);
      if (btn && isVisible(btn) && !btn.hasAttribute('disabled') && btn.getAttribute('aria-disabled') !== 'true') {
        return btn;
      }
    }
  }

  // Search form or nearby container first
  const container = editor.closest('form') ?? editor.parentElement?.parentElement ?? document.body;
  const universalSelectors = [
    'button[data-testid*="send" i]',
    'button[aria-label*="send" i]',
    'button[aria-label*="submit" i]',
    'button[type="submit"]'
  ];

  for (const sel of universalSelectors) {
    const btn = container.querySelector(sel);
    if (btn && isVisible(btn) && !btn.hasAttribute('disabled') && btn.getAttribute('aria-disabled') !== 'true') {
      return btn;
    }
  }

  return null;
}

export function isPageStreaming(): boolean {
  const hint = getCurrentHostHint();
  const selectors = [
    ...(hint?.stopSelectors ?? []),
    'button[data-testid="stop-button"]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Stop response" i]',
    '[aria-busy="true"][data-message-author-role="assistant"]'
  ];

  for (const sel of selectors) {
    try {
      const el = document.querySelector(sel);
      if (el && isVisible(el)) return true;
    } catch {
      // ignore invalid selector
    }
  }
  return false;
}

/**
 * Inserts text into the active web AI chat box using framework-compatible events
 * (React, ProseMirror, Quill, Lexical, Angular) and optionally submits the message.
 */
export function insertTextIntoChat(text: string, autoSubmit = false): { ok: boolean; reason?: string } {
  const editor = findChatEditor();
  if (!editor) {
    return { ok: false, reason: 'Could not locate chat input box on this page.' };
  }

  editor.focus();

  if (editor instanceof HTMLTextAreaElement || editor instanceof HTMLInputElement) {
    const proto =
      editor instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    const prefix = editor.value.trim().length > 0 ? editor.value + '\n\n' : '';
    const nextVal = prefix + text;

    if (nativeSetter) {
      nativeSetter.call(editor, nextVal);
    } else {
      editor.value = nextVal;
    }
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    editor.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (editor.isContentEditable) {
    // Move selection to the end of the editor
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(range);

    const needsBreak = (editor.innerText || '').trim().length > 0;
    const payload = needsBreak ? '\n\n' + text : text;

    let inserted = false;
    try {
      inserted = document.execCommand('insertText', false, payload);
    } catch {
      inserted = false;
    }

    if (!inserted) {
      // Fallback: synthetic ClipboardEvent paste (handled by ProseMirror/Slate/Lexical)
      const dt = new DataTransfer();
      dt.setData('text/plain', payload);
      const pasteEv = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      editor.dispatchEvent(pasteEv);

      // Final fallback if paste was not intercepted
      if (!(editor.innerText || '').includes(text.slice(0, 24))) {
        editor.textContent = (editor.textContent ? editor.textContent + '\n\n' : '') + text;
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: payload }));
      }
    }
  }

  if (autoSubmit) {
    window.setTimeout(() => {
      const btn = findSubmitButton(editor);
      if (btn) {
        btn.click();
      } else {
        editor.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true
          })
        );
      }
    }, 150);
  }

  return { ok: true };
}
