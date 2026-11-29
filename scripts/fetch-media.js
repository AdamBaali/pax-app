#!/usr/bin/env node
// Try to recover product images the original capture missed.
//
//   npm run fetch-media
//
// Finds every `static/media/*` file the bundle references that isn't in
// public/static/media, then tries PAX's old host and the Internet Archive.
// Each file is checked to be a real image before it's saved. Until a file is
// recovered, patches.js shows a photo of the same device family instead.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MEDIA_DIR = path.join(ROOT, 'static', 'media');
const BUNDLES = ['static/js/main.54fae5f0.js', 'static/css/main.fa6451f6.css'];
const SOURCES = [
  (name) => `https://web-app.pax.com/static/media/${encodeURIComponent(name)}`,
  (name) => `https://web.archive.org/web/2026id_/https://web-app.pax.com/static/media/${encodeURIComponent(name)}`,
];

// Magic numbers for the formats the bundle uses.
const SIGNATURES = {
  '.png': [0x89, 0x50, 0x4e, 0x47],
  '.jpg': [0xff, 0xd8, 0xff],
  '.woff': [0x77, 0x4f, 0x46, 0x46],
  '.woff2': [0x77, 0x4f, 0x46, 0x32],
};

const looksValid = (name, bytes) => {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.svg') return bytes.subarray(0, 256).toString().includes('<svg');
  const sig = SIGNATURES[ext];
  return !sig || sig.every((b, i) => bytes[i] === b);
};

async function referencedMedia() {
  const names = new Set();
  for (const file of BUNDLES) {
    const text = await fs.readFile(path.join(ROOT, file), 'utf8');
    for (const [, name] of text.matchAll(/(?:static\/|\.\.\/)media\/([^"')\s]+)/g)) names.add(decodeURIComponent(name));
  }
  return [...names].sort();
}

async function download(name) {
  for (const source of SOURCES) {
    const url = source(name);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) continue;
      const bytes = Buffer.from(await res.arrayBuffer());
      if (looksValid(name, bytes)) return { bytes, url };
    } catch {
      // Try the next source.
    }
  }
  return null;
}

const present = new Set(await fs.readdir(MEDIA_DIR));
const missing = (await referencedMedia()).filter((name) => !present.has(name));
console.log(`${missing.length} referenced file(s) missing from public/static/media`);

let recovered = 0;
for (const name of missing) {
  const result = await download(name);
  if (result) {
    await fs.writeFile(path.join(MEDIA_DIR, name), result.bytes);
    recovered++;
    console.log(`✓ ${name}  (${new URL(result.url).host})`);
  } else {
    console.log(`✗ ${name}`);
  }
}
console.log(`\nRecovered ${recovered} of ${missing.length}.`);
