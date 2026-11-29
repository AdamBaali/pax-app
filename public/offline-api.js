// In-browser stand-in for PAX's consumer-service API (`/api/v1/*`).
//
// The original web app talks to a PAX backend for accounts, analytics and
// firmware checks. None of that is needed to control a device over Bluetooth,
// so this script answers those calls inside the page, before they reach the
// network. That keeps the site 100% static: it runs on GitHub Pages,
// Cloudflare or any file host without a server.
//
// Loaded as a classic script before the app bundle. The app makes its calls
// through axios, which uses XMLHttpRequest, so both XHR and fetch are covered.

(function (root) {
  'use strict';

  const MOCK_UUID = 'local-anonymous-00000000-0000-0000-0000-000000000001';
  const MOCK_TOKEN = 'local-mock-bearer-token.not-a-real-jwt';

  const ANONYMOUS_USER = {
    uuid: MOCK_UUID,
    peripheralId: null,
    type: 'ANONYMOUS',
    devices: [],
    recentlyViewedPods: [],
    recentSearches: [],
    location: null,
    email: null,
    anonymousUsageHistory: null,
    hasVerifiedEmail: false,
    roles: null,
    profile: null,
    dataSharingPreferences: { shareUsageData: false },
  };

  // The app reads `response.data.credentials.token` after sign-in.
  const SIGNED_IN_USER = { ...ANONYMOUS_USER, credentials: { token: MOCK_TOKEN } };

  /** First match wins. Paths are relative to /api/v1. */
  const ROUTES = [
    { method: 'POST', path: /^\/anonymous-users$/, status: 201, body: SIGNED_IN_USER },
    { method: 'POST', path: /^\/anonymous-users\/login$/, status: 200, body: SIGNED_IN_USER },
    { method: 'GET', path: /^\/users\/me$/, status: 200, body: ANONYMOUS_USER },
    { method: 'GET', path: /^\/experiments\/assigned-variations$/, status: 200, body: { assignedVariations: [] } },
    { method: 'GET', path: /^\/announcements\/email-collection$/, status: 200, body: { viewed: true } },
    // Firmware update check: always "up to date", so the app never tries to
    // download an update from a server that no longer exists.
    {
      method: 'GET',
      path: /^\/models\/[^/]+\/devices\/[^/]+\/firmware$/,
      status: 200,
      body: { up_to_date: true, version: null },
    },
  ];

  const API_PATH = /\/api\/v1(\/.*)$/;

  /**
   * Resolve an API call to a status and JSON body.
   *
   * Unknown endpoints get `200 {}` rather than a 404: the app treats most errors
   * as fatal, and an empty object is what it expects from fire-and-forget calls
   * such as analytics events.
   *
   * @param {string} method HTTP method, e.g. "GET".
   * @param {string} pathname URL path, e.g. "/api/v1/users/me".
   * @returns {{ status: number, body: unknown, matched: boolean } | null}
   *   null when the path isn't an API call at all.
   */
  function resolveApi(method, pathname) {
    const api = API_PATH.exec(pathname);
    if (!api) return null;
    const upper = String(method).toUpperCase();
    const route = ROUTES.find((r) => r.method === upper && r.path.test(api[1]));
    return route
      ? { status: route.status, body: route.body, matched: true }
      : { status: 200, body: {}, matched: false };
  }

  const STATUS_TEXT = { 200: 'OK', 201: 'Created' };

  /** Match a URL against the API, but only on this page's own origin. */
  function resolveUrl(win, method, url) {
    let parsed;
    try {
      parsed = new URL(String(url), win.location.href);
    } catch {
      return null;
    }
    if (parsed.origin !== win.location.origin) return null;
    const result = resolveApi(method, parsed.pathname);
    if (result && !result.matched) win.console.debug(`[offline-api] stubbed ${method} ${parsed.pathname}`);
    return result;
  }

  function install(win) {
    // ---- XMLHttpRequest (used by axios) ----------------------------------
    const proto = win.XMLHttpRequest.prototype;
    const nativeOpen = proto.open;
    const nativeSend = proto.send;
    const pending = new WeakMap();

    proto.open = function open(method, url, ...rest) {
      const result = resolveUrl(win, method, url);
      if (result) pending.set(this, { result, url: new URL(String(url), win.location.href).href });
      else pending.delete(this);
      return nativeOpen.call(this, method, url, ...rest);
    };

    proto.send = function send(body) {
      const stub = pending.get(this);
      if (!stub) return nativeSend.call(this, body);

      const xhr = this;
      const text = JSON.stringify(stub.result.body);
      // XHR state lives in prototype getters; own properties shadow them.
      // axios reads responseText unless it asked for a blob or arraybuffer.
      const fake = {
        readyState: 4,
        status: stub.result.status,
        statusText: STATUS_TEXT[stub.result.status] || 'OK',
        responseURL: stub.url,
        responseText: text,
        response: xhr.responseType === 'json' ? JSON.parse(text) : text,
      };
      for (const [key, value] of Object.entries(fake)) {
        Object.defineProperty(xhr, key, { configurable: true, value });
      }
      Object.defineProperty(xhr, 'getAllResponseHeaders', {
        configurable: true,
        value: () => 'content-type: application/json\r\n',
      });
      Object.defineProperty(xhr, 'getResponseHeader', {
        configurable: true,
        value: (name) => (String(name).toLowerCase() === 'content-type' ? 'application/json' : null),
      });

      // Deliver asynchronously, like a real request.
      setTimeout(() => {
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new ProgressEvent('load'));
        xhr.dispatchEvent(new ProgressEvent('loadend'));
      }, 0);
      return undefined;
    };

    // ---- fetch -----------------------------------------------------------
    const nativeFetch = win.fetch;
    win.fetch = function fetch(input, init) {
      const url = input instanceof win.Request ? input.url : input;
      const method = (init && init.method) || (input instanceof win.Request ? input.method : 'GET');
      const result = resolveUrl(win, method, url);
      if (!result) return nativeFetch.call(this, input, init);
      return Promise.resolve(
        new win.Response(JSON.stringify(result.body), {
          status: result.status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    };
  }

  root.PaxOfflineApi = { resolveApi };
  if (root.XMLHttpRequest) install(root);
})(typeof window !== 'undefined' ? window : globalThis);
