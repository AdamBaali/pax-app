import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveApi } from '../src/api.js';
import worker from '../src/worker.js';

test('anonymous sign-up returns a token where the app expects it', () => {
  const { status, body, matched } = resolveApi('POST', '/api/v1/anonymous-users');
  assert.equal(matched, true);
  assert.equal(status, 201);
  assert.equal(typeof body.credentials.token, 'string');
  assert.equal(body.type, 'ANONYMOUS');
  assert.deepEqual(body.dataSharingPreferences, { shareUsageData: false });
});

test('profile lookups never leak a token', () => {
  const { body } = resolveApi('GET', '/api/v1/users/me');
  assert.equal(body.credentials, undefined);
});

test('firmware checks always report up to date', () => {
  const { body, matched } = resolveApi('get', '/api/v1/models/PAX_3/devices/ABC123/firmware');
  assert.equal(matched, true);
  assert.deepEqual(body, { up_to_date: true, version: null });
});

test('firmware route does not match extra path segments', () => {
  assert.equal(resolveApi('GET', '/api/v1/models/a/b/devices/c/firmware').matched, false);
});

test('method must match', () => {
  assert.equal(resolveApi('GET', '/api/v1/anonymous-users').matched, false);
});

test('unknown endpoints get an empty 200 so the app keeps running', () => {
  assert.deepEqual(resolveApi('POST', '/api/v1/analytics/events'), { status: 200, body: {}, matched: false });
});

test('worker answers API calls as JSON and passes everything else to static assets', async () => {
  const assets = { fetch: async () => new Response('static') };
  const silence = console.warn;
  console.warn = () => {};
  try {
    const api = await worker.fetch(new Request('https://x.test/api/v1/users/me'), { ASSETS: assets });
    assert.equal(api.headers.get('content-type'), 'application/json');
    assert.equal((await api.json()).type, 'ANONYMOUS');

    const page = await worker.fetch(new Request('https://x.test/device'), { ASSETS: assets });
    assert.equal(await page.text(), 'static');
  } finally {
    console.warn = silence;
  }
});
