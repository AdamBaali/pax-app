// Stand-in for PAX's consumer-service API (`/api/v1/*`).
//
// The original web app talks to a PAX backend for accounts, analytics and
// firmware checks. None of that is needed to control a device over Bluetooth,
// so we answer just enough for the app to boot as an anonymous user.
//
// This module is pure (no Node or Workers APIs) so the Cloudflare Worker and
// the local dev server share exactly the same behaviour.

export const API_PREFIX = '/api/';

const MOCK_UUID = 'local-anonymous-00000000-0000-0000-0000-000000000001';
const MOCK_TOKEN = 'local-mock-bearer-token.not-a-real-jwt';

const ANONYMOUS_USER = Object.freeze({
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
});

// The app reads `response.data.credentials.token` after sign-in.
const SIGNED_IN_USER = { ...ANONYMOUS_USER, credentials: { token: MOCK_TOKEN } };

/**
 * Route table. Each entry matches on method + a path regex and returns
 * `[status, body]`. First match wins.
 * @type {Array<{ method: string, path: RegExp, reply: [number, unknown] }>}
 */
const ROUTES = [
  { method: 'POST', path: /^\/api\/v1\/anonymous-users$/, reply: [201, SIGNED_IN_USER] },
  { method: 'POST', path: /^\/api\/v1\/anonymous-users\/login$/, reply: [200, SIGNED_IN_USER] },
  { method: 'GET', path: /^\/api\/v1\/users\/me$/, reply: [200, ANONYMOUS_USER] },
  { method: 'GET', path: /^\/api\/v1\/experiments\/assigned-variations$/, reply: [200, { assignedVariations: [] }] },
  { method: 'GET', path: /^\/api\/v1\/announcements\/email-collection$/, reply: [200, { viewed: true }] },
  // Firmware update check: always report "up to date" so the app never tries
  // to download an update from a server that no longer exists.
  {
    method: 'GET',
    path: /^\/api\/v1\/models\/[^/]+\/devices\/[^/]+\/firmware$/,
    reply: [200, { up_to_date: true, version: null }],
  },
];

/**
 * Resolve an API request to a status code and JSON body.
 *
 * Unknown endpoints get `200 {}` rather than a 404: the bundle treats most
 * errors as fatal, and an empty object is what it expects from fire-and-forget
 * calls such as analytics events.
 *
 * @param {string} method HTTP method, e.g. "GET".
 * @param {string} pathname URL path, e.g. "/api/v1/users/me".
 * @returns {{ status: number, body: unknown, matched: boolean }}
 */
export function resolveApi(method, pathname) {
  const upper = method.toUpperCase();
  for (const route of ROUTES) {
    if (route.method === upper && route.path.test(pathname)) {
      const [status, body] = route.reply;
      return { status, body, matched: true };
    }
  }
  return { status: 200, body: {}, matched: false };
}
