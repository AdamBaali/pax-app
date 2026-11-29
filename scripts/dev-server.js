#!/usr/bin/env node
// Zero-dependency local server.
//
//   npm run dev                                     # serves public/ at /
//   node scripts/dev-server.js --dir _site --base /pax-app/
//                                                   # serves a GitHub Pages build
//
// It behaves like the hosts this site deploys to: static files, headers from
// `_headers` (as on Cloudflare), and page loads of unknown routes get
// 404.html if there is one (as on GitHub Pages), else index.html.
//
// Web Bluetooth needs a secure context. http://localhost counts as one; any
// other host needs HTTPS. To use HTTPS, set SSL_CERT and SSL_KEY (for example,
// certificates from `mkcert`).

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const { values } = parseArgs({
  options: {
    dir: { type: 'string', default: 'public' },
    base: { type: 'string', default: '/' },
  },
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', values.dir);
const BASE = `/${values.base.replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');
const PORT = Number(process.env.PORT) || 8443;
const HOST = process.env.HOST || '127.0.0.1';
const { SSL_CERT, SSL_KEY } = process.env;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

// Files hosts treat as configuration rather than content.
const HIDDEN_FILES = new Set(['/_headers', '/_redirects']);

/**
 * Minimal parser for the Cloudflare `_headers` format: a path pattern on its
 * own line (`*` is a wildcard), followed by indented `Name: value` lines.
 * @returns {Array<{ pattern: RegExp, headers: Array<[string, string]> }>}
 */
function loadHeaderRules() {
  const file = path.join(ROOT, '_headers');
  if (!fs.existsSync(file)) return [];

  const rules = [];
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;

    if (!/^\s/.test(line)) {
      const escaped = line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      rules.push({ pattern: new RegExp(`^${escaped}$`), headers: [] });
    } else if (rules.length) {
      const i = line.indexOf(':');
      if (i > 0) rules.at(-1).headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

const HEADER_RULES = loadHeaderRules();

function applyHeaderRules(res, pathname) {
  for (const { pattern, headers } of HEADER_RULES) {
    if (pattern.test(pathname)) for (const [name, value] of headers) res.setHeader(name, value);
  }
}

/** Map a site path to a file under ROOT, or null if it escapes ROOT. */
function resolveFile(sitePath) {
  const file = path.normalize(path.join(ROOT, sitePath));
  return file.startsWith(ROOT + path.sep) ? file : null;
}

async function readIfFile(file) {
  try {
    const stat = await fsp.stat(file);
    return stat.isFile() ? await fsp.readFile(file) : null;
  } catch {
    return null;
  }
}

/** True for a browser page load (as opposed to an image, script or fetch). */
function isNavigation(req, pathname) {
  const mode = req.headers['sec-fetch-mode'];
  if (mode) return mode === 'navigate';
  return !path.extname(pathname) || (req.headers.accept || '').includes('text/html');
}

function send(res, req, status, file, data) {
  const type = MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': data.length });
  res.end(req.method === 'HEAD' ? undefined : data);
}

async function handleRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }

  if (pathname === BASE.slice(0, -1)) {
    res.writeHead(301, { Location: BASE }).end();
    return;
  }
  if (!pathname.startsWith(BASE)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end(`Not found (site is at ${BASE})`);
    return;
  }

  const sitePath = `/${pathname.slice(BASE.length)}`;
  applyHeaderRules(res, sitePath);

  const file = HIDDEN_FILES.has(sitePath) ? null : resolveFile(sitePath.endsWith('/') ? `${sitePath}index.html` : sitePath);
  const data = file && (await readIfFile(file));
  if (data) {
    send(res, req, 200, file, data);
    return;
  }

  // Unknown route: page loads get the app; missing images etc. get a 404.
  if (isNavigation(req, pathname)) {
    for (const [name, status] of [['404.html', 404], ['index.html', 200]]) {
      const fallback = path.join(ROOT, name);
      const html = await readIfFile(fallback);
      if (html) {
        send(res, req, status, fallback, html);
        return;
      }
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
}

function createServer() {
  const handler = (req, res) =>
    handleRequest(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });

  if (SSL_CERT && SSL_KEY) {
    const tls = { cert: fs.readFileSync(SSL_CERT), key: fs.readFileSync(SSL_KEY) };
    return { server: https.createServer(tls, handler), proto: 'https' };
  }
  return { server: http.createServer(handler), proto: 'http' };
}

const { server, proto } = createServer();
server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' || HOST === '127.0.0.1' ? 'localhost' : HOST;
  console.log(`PAX web app: ${proto}://${shown}:${PORT}${BASE}device`);
  if (proto === 'http' && HOST !== '127.0.0.1') {
    console.log('Note: browsers only allow Web Bluetooth over HTTPS (or on localhost).');
  }
});
