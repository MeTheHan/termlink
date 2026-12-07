import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as esbuild from 'esbuild';

const DIST = path.resolve('dist');
fs.mkdirSync(path.join(DIST, 'icons'), { recursive: true });

// Minimal zero-dependency PNG generator for crisp reproducible extension icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createTermLinkIconPng(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = (y * size + x) * 4;
    pixels[idx] = r;
    pixels[idx + 1] = g;
    pixels[idx + 2] = b;
    pixels[idx + 3] = a;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Rounded rectangle SDF
      const cx = Math.min(Math.max(x + 0.5, radius), size - radius);
      const cy = Math.min(Math.max(y + 0.5, radius), size - radius);
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist > radius) {
        setPx(x, y, 0, 0, 0, 0);
        continue;
      }

      // Dark gradient background (#091118 -> #111c27)
      const t = (x + y) / (2 * size);
      let r = Math.round(9 + t * 10);
      let g = Math.round(17 + t * 14);
      let b = Math.round(24 + t * 18);

      // Subtle emerald border glow
      if (dist > radius - Math.max(1.2, size * 0.045)) {
        r = 16;
        g = 185;
        b = 129;
      }

      // Draw crisp ">_" terminal glyph
      const nx = x / size;
      const ny = y / size;
      const stroke = Math.max(0.065, 1.5 / size);

      // ">" upper arm: (0.22, 0.30) -> (0.46, 0.50)
      const dUpper = Math.abs((ny - 0.30) - ((0.50 - 0.30) / (0.46 - 0.22)) * (nx - 0.22));
      const inUpper = nx >= 0.21 && nx <= 0.47 && ny >= 0.28 && ny <= 0.52 && dUpper < stroke;

      // ">" lower arm: (0.22, 0.70) -> (0.46, 0.50)
      const dLower = Math.abs((ny - 0.70) - ((0.50 - 0.70) / (0.46 - 0.22)) * (nx - 0.22));
      const inLower = nx >= 0.21 && nx <= 0.47 && ny >= 0.48 && ny <= 0.72 && dLower < stroke;

      // "_" underscore bar: (0.54, 0.67) -> (0.79, 0.67)
      const inUnderscore = nx >= 0.53 && nx <= 0.80 && Math.abs(ny - 0.67) < stroke * 0.85;

      if (inUpper || inLower) {
        r = 16;
        g = 185;
        b = 129;
      } else if (inUnderscore) {
        r = 34;
        g = 211;
        b = 238;
      }

      setPx(x, y, r, g, b, 255);
    }
  }

  const rawRows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    rawRows[y * (size * 4 + 1)] = 0; // filter none
    pixels.copy(rawRows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(rawRows);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(DIST, 'icons', `icon${size}.png`), createTermLinkIconPng(size));
}

await Promise.all([
  esbuild.build({
    entryPoints: ['src/background.ts'],
    bundle: true,
    platform: 'browser',
    target: 'chrome116',
    format: 'esm',
    outfile: 'dist/background.js',
    sourcemap: true
  }),
  esbuild.build({
    entryPoints: ['src/content.ts'],
    bundle: true,
    platform: 'browser',
    target: 'chrome116',
    format: 'iife',
    outfile: 'dist/content.js',
    sourcemap: true
  }),
  esbuild.build({
    entryPoints: ['src/sidepanel.ts'],
    bundle: true,
    platform: 'browser',
    target: 'chrome116',
    format: 'iife',
    outfile: 'dist/sidepanel.js',
    sourcemap: true
  })
]);

fs.copyFileSync('manifest.json', path.join(DIST, 'manifest.json'));
fs.copyFileSync('src/sidepanel.html', path.join(DIST, 'sidepanel.html'));
fs.copyFileSync('src/sidepanel.css', path.join(DIST, 'sidepanel.css'));

console.log('Built Chrome MV3 extension in packages/extension/dist');
