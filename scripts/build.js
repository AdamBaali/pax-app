#!/usr/bin/env node
// Build a copy of public/ for hosting under a sub-path, such as GitHub Pages
// project sites (https://<user>.github.io/<repo>/).
//
//   node scripts/build.js --base /pax-app/ --out _site
//
// public/ is served from `/` as-is (Cloudflare, `npm run dev`). For a
// sub-path, only index.html needs changing: its links are rewritten to start
// with the base. Everything else works out the base at runtime (see
// public/patches.js). The build also writes 404.html, a copy of index.html,
// which GitHub Pages serves for any unknown URL. That's how reloading a deep
// link such as /pax-app/device/pax-3 still opens the app.

import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'public');

// Files that only mean something to Cloudflare.
const SKIP = new Set(['_headers', '_redirects']);

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: '/' },
    out: { type: 'string', default: 'dist' },
  },
});

/** Normalise to a leading and trailing slash: "pax-app" → "/pax-app/". */
function normaliseBase(base) {
  const trimmed = base.trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

/** Point root-relative src/href attributes at the base path. */
function rebaseHtml(html, base) {
  return html.replace(/\b(src|href)="\/(?!\/)/g, `$1="${base}`);
}

const base = normaliseBase(values.base);
const out = path.resolve(ROOT, values.out);

await fs.rm(out, { recursive: true, force: true });
await fs.cp(SOURCE, out, {
  recursive: true,
  filter: (src) => !SKIP.has(path.relative(SOURCE, src)),
});

const html = rebaseHtml(await fs.readFile(path.join(SOURCE, 'index.html'), 'utf8'), base);
await fs.writeFile(path.join(out, 'index.html'), html);
await fs.writeFile(path.join(out, '404.html'), html);
// Serve files as-is; don't run them through Jekyll.
await fs.writeFile(path.join(out, '.nojekyll'), '');

console.log(`Built ${path.relative(ROOT, out)}/ for base path ${base}`);
