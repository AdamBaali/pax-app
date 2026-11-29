import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;

function build(base) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pax-build-'));
  execFileSync(process.execPath, ['scripts/build.js', '--base', base, '--out', out], { cwd: root });
  return out;
}

test('GitHub Pages build points every link at the base path', () => {
  const out = build('pax-app');
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const links = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 6);
  for (const link of links) assert.match(link, /^\/pax-app\//);
  assert.equal(fs.readFileSync(path.join(out, '404.html'), 'utf8'), html);
  assert.ok(fs.existsSync(path.join(out, '.nojekyll')));
  assert.ok(!fs.existsSync(path.join(out, '_headers')));
  assert.ok(fs.existsSync(path.join(out, 'static/js/main.54fae5f0.js')));
});

test('root build leaves links unchanged', () => {
  const out = build('/');
  assert.equal(
    fs.readFileSync(path.join(out, 'index.html'), 'utf8'),
    fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'),
  );
});
