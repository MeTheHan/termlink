import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['src/cli.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'esm',
  outfile: 'dist/cli.js',
  sourcemap: true,
  banner: {
    js: '#!/usr/bin/env node'
  },
  external: ['ws']
});

// Sync root README & LICENSE so the npm package page matches GitHub
const repoRoot = path.resolve('../..');
if (fs.existsSync(path.join(repoRoot, 'README.md'))) {
  fs.copyFileSync(path.join(repoRoot, 'README.md'), path.resolve('README.md'));
}
if (fs.existsSync(path.join(repoRoot, 'LICENSE'))) {
  fs.copyFileSync(path.join(repoRoot, 'LICENSE'), path.resolve('LICENSE'));
}

console.log('Built packages/cli/dist/cli.js');
