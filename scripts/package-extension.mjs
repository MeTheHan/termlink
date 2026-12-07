import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const extDist = path.join(root, 'packages', 'extension', 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const outDir = path.join(root, 'dist');
const outZip = path.join(outDir, `termlink-extension-v${pkg.version}.zip`);

if (!fs.existsSync(extDist)) {
  console.error('Extension dist not found. Run `npm run build` first.');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(outZip)) fs.unlinkSync(outZip);

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${extDist}\\*' -DestinationPath '${outZip}' -Force`
    ],
    { stdio: 'inherit' }
  );
} else {
  execFileSync('zip', ['-r', outZip, '.'], { cwd: extDist, stdio: 'inherit' });
}

console.log(`Packaged extension archive: ${outZip}`);
