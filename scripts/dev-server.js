#!/usr/bin/env node
// Zero-dependency local server, for running the app without a Cloudflare
// account:
//
//   node scripts/dev-server.js        # or: npm run dev
//
// It behaves like the deployed Worker: static files from public/, headers from
// public/_headers, `/api/*` answered by src/api.js, and unknown routes fall back
// to index.html (single-page app).
//
// Web Bluetooth needs a secure context. http://localhost counts as one; any
// other host needs HTTPS. To use HTTPS, set SSL_CERT and SSL_KEY (for example,
// certificates from `mkcert`).

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { API_PREFIX, resolveApi } from '../src/api.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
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

// Files Cloudflare treats as configuration rather than content.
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

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** Map a URL path to a file under ROOT, or null if it escapes ROOT. */
function resolveFile(pathname) {
  const file = path.normalize(path.join(ROOT, pathname));
  return file.startsWith(ROOT + path.sep) || file === ROOT ? file : null;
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

async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }

  if (pathname.startsWith(API_PREFIX)) {
    const { status, body, matched } = resolveApi(req.method, pathname);
    if (!matched) console.warn(`Unhandled API call: ${req.method} ${pathname}`);
    sendJson(res, status, body);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const file = HIDDEN_FILES.has(pathname) ? null : resolveFile(pathname === '/' ? '/index.html' : pathname);
  let served = file;
  let data = file && (await readIfFile(file));

  // Single-page-app fallback: page navigations to unknown routes render
  // index.html, like `not_found_handling: "single-page-application"` on
  // Cloudflare. Missing files such as images still get a real 404.
  if (!data) {
    if (!isNavigation(req, pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    served = path.join(ROOT, 'index.html');
    data = await readIfFile(served);
  }

  applyHeaderRules(res, pathname);
  const type = MIME_TYPES[path.extname(served).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length });
  res.end(req.method === 'HEAD' ? undefined : data);
}

function createServer() {
  const handler = (req, res) =>
    handleRequest(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });

  if (SSL_CERT && SSL_KEY) {
    return { server: https.createServer({ cert: fs.readFileSync(SSL_CERT), key: fs.readFileSync(SSL_KEY) }, handler), proto: 'https' };
  }
  return { server: http.createServer(handler), proto: 'http' };
}

const { server, proto } = createServer();
server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' || HOST === '127.0.0.1' ? 'localhost' : HOST;
  console.log(`PAX web app: ${proto}://${shown}:${PORT}/device`);
  if (proto === 'http' && HOST !== '127.0.0.1') {
    console.log('Note: browsers only allow Web Bluetooth over HTTPS (or on localhost).');
  }
});
