import { PROTOCOL_VERSION } from '@termlink/protocol';
import { formatHelpText, parseCliArgs } from './config.js';
import { TermLinkServer } from './server.js';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const GREEN = '\x1b[32m';
const CYAN = '\x1b[36m';
const YELLOW = '\x1b[33m';

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.showHelp) {
    console.log(formatHelpText());
    process.exit(0);
  }

  if (opts.showVersion) {
    console.log(PROTOCOL_VERSION);
    process.exit(0);
  }

  const server = new TermLinkServer({
    port: opts.port,
    allowPortFallback: !opts.explicitPort,
    token: opts.token,
    cwd: opts.cwd,
    mode: opts.mode,
    shell: opts.shell,
    allowOutsideCwd: opts.allowOutsideCwd,
    redactSecrets: opts.redactSecrets,
    onLog: (event) => {
      const time = new Date().toLocaleTimeString('en-US', { hour12: false });
      console.log(`${DIM}[${time}]${RESET} ${event}`);
    }
  });

  await server.start();
  const host = server.getHostInfo();

  console.log('');
  console.log(`${GREEN}${BOLD}  ⚡ TermLink v${PROTOCOL_VERSION}${RESET} ${DIM}— Local AI Terminal Bridge${RESET}`);
  console.log(`${DIM}  ─────────────────────────────────────────────────────────────${RESET}`);
  console.log(`  ${BOLD}Workspace:${RESET}    ${host.workspaceRoot}`);
  console.log(`  ${BOLD}Shell:${RESET}        ${host.shell} ${DIM}(${host.platform}/${host.arch})${RESET}`);
  console.log(`  ${BOLD}Mode:${RESET}         ${YELLOW}${host.mode}${RESET} ${DIM}| Secret Shield: ${host.redactSecrets ? 'ON' : 'OFF'}${RESET}`);
  console.log(`  ${BOLD}Console:${RESET}      ${CYAN}${server.dashboardUrl}${RESET}`);
  console.log(`  ${BOLD}1-Click Pair:${RESET} ${CYAN}${server.pairingUrl}${RESET}`);
  console.log(`${DIM}  ─────────────────────────────────────────────────────────────${RESET}`);
  console.log(`  ${DIM}Bound strictly to 127.0.0.1:${host.port}. Press Ctrl+C to stop.${RESET}`);
  console.log('');

  const shutdown = async () => {
    console.log(`\n${DIM}Shutting down TermLink...${RESET}`);
    await server.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('TermLink fatal error:', err);
  process.exit(1);
});
