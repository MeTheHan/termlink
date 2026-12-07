import type { HostInfo } from './types.js';

export interface PromptContext {
  platform?: string;
  shell?: string;
  cwd?: string;
}

/**
 * Generates the compact, universal System Prompt that turns ANY browser AI
 * (ChatGPT, Claude, Gemini, DeepSeek, Grok, Qwen, Open WebUI) into a local terminal & coding agent.
 */
export function buildAgentSystemPrompt(ctx: PromptContext = {}): string {
  const osLine = ctx.platform ? `OS: ${ctx.platform}` : 'OS: local machine';
  const shellLine = ctx.shell ? `Shell: ${ctx.shell}` : 'Shell: default user shell';
  const cwdLine = ctx.cwd ? `Workspace: ${ctx.cwd}` : 'Workspace: active directory';

  return [
    `You are connected to my local machine via **TermLink**.`,
    `Environment — ${osLine} | ${shellLine} | ${cwdLine}`,
    ``,
    `When you need to inspect files, run commands, or edit code, output a fenced code block using one of these 4 actions:`,
    ``,
    `1. Run a terminal command:`,
    '```termlink:run',
    '# termlink:run',
    'git status',
    '```',
    ``,
    `2. Read a local file (optional line range):`,
    '```termlink:read',
    '# termlink:read src/index.ts:1-120',
    '```',
    ``,
    `3. Surgically patch an existing file (preferred for edits):`,
    '```termlink:patch',
    '# termlink:patch path="src/app.ts"',
    '<<<<<<< SEARCH',
    'const timeout = 1000;',
    '=======',
    'const timeout = 5000;',
    '>>>>>>> REPLACE',
    '```',
    ``,
    `4. Create or overwrite a whole file:`,
    '```termlink:write',
    '# termlink:write path="src/hello.ts"',
    'export const hello = "world";',
    '```',
    ``,
    `Rules:`,
    `- Emit **one action block per message** when you need to observe its result before deciding the next step.`,
    `- Wait for the \`[TermLink | ...]\` output message before continuing.`,
    `- Keep commands concise, non-interactive (use \`--yes\` / \`-y\` flags), and compatible with my OS & shell above.`,
    `- Once the task is complete, summarize the changes clearly without emitting another action block.`
  ].join('\n');
}

export function buildAgentSystemPromptFromHost(host: HostInfo, cwd?: string): string {
  return buildAgentSystemPrompt({
    platform: `${host.platform} (${host.arch})`,
    shell: host.shell,
    cwd: cwd ?? host.workspaceRoot
  });
}
