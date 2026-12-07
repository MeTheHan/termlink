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

console.log('Built packages/cli/dist/cli.js');
