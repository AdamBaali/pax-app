import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// offline-api.js is a classic browser script. Run it in a bare context (no
// XMLHttpRequest, so it doesn't install itself) and use what it exposes.
const source = fs.readFileSync(new URL('../public/offline-api.js', import.meta.url), 'utf8');
const context = {};
vm.runInNewContext(source, context);
const { resolveApi } = context.PaxOfflineApi;

// Objects from another vm context fail deepStrictEqual's prototype check.
const plain = (value) => JSON.parse(JSON.stringify(value));

test('anonymous sign-up returns a token where the app expects it', () => {
  const { status, body, matched } = resolveApi('POST', '/api/v1/anonymous-users');
  assert.equal(matched, true);
  assert.equal(status, 201);
  assert.equal(typeof body.credentials.token, 'string');
  assert.equal(body.type, 'ANONYMOUS');
  assert.deepEqual(plain(body.dataSharingPreferences), { shareUsageData: false });
});

test('works under a sub-path such as GitHub Pages', () => {
  assert.equal(resolveApi('GET', '/pax-app/api/v1/users/me').matched, true);
});

test('profile lookups never include a token', () => {
  assert.equal(resolveApi('GET', '/api/v1/users/me').body.credentials, undefined);
});

test('firmware checks always report up to date', () => {
  const { body, matched } = resolveApi('get', '/api/v1/models/PAX_3/devices/ABC123/firmware');
  assert.equal(matched, true);
  assert.deepEqual(plain(body), { up_to_date: true, version: null });
});

test('firmware route does not match extra path segments', () => {
  assert.equal(resolveApi('GET', '/api/v1/models/a/b/devices/c/firmware').matched, false);
});

test('method must match', () => {
  assert.equal(resolveApi('GET', '/api/v1/anonymous-users').matched, false);
});

test('unknown endpoints get an empty 200 so the app keeps running', () => {
  assert.deepEqual(plain(resolveApi('POST', '/api/v1/analytics/events')), { status: 200, body: {}, matched: false });
});

test('non-API paths are left alone', () => {
  assert.equal(resolveApi('GET', '/static/js/main.js'), null);
  assert.equal(resolveApi('GET', '/device/api'), null);
});
