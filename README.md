# PAX Control (self-hosted PAX web app)

Control your PAX vaporizer from a browser over Bluetooth: temperature, heating
profiles, brightness, haptics, device lock and so on. PAX shut down its own web
app (`web-app.pax.com`) in 2026. This repo keeps a copy of it running on
Cloudflare's free tier, with the PAX servers it relied on replaced by a few
stub endpoints and all third-party tracking removed.

## Which devices work?

| Device | Works? | Notes |
| --- | --- | --- |
| PAX 3 (and PAX 3.5) | ✅ | Pick **PAX 3**. You'll be asked for the serial number on the back of the device; it's used for the Bluetooth encryption key. |
| PAX Era Pro | ✅ | |
| PAX Era | ✅ | |
| PAX Plus | ❓ | Not in this version of the app. |
| PAX FOUR | ❌ | No Bluetooth; it's controlled by the button only. |
| PAX Mini | ❌ | No Bluetooth; it's controlled by the button only. |

## Which browsers work?

The page uses [Web Bluetooth](https://developer.mozilla.org/docs/Web/API/Web_Bluetooth_API),
which needs HTTPS (or `localhost`).

- **iPhone / iPad:** Safari and Chrome on iOS do **not** support Web Bluetooth.
  Install a browser that does, such as
  [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) or
  PAX's own recommendation, [Connect Browser](https://apps.apple.com/us/app/connect-browser/id1543475842),
  and open your site's `/device` page in it. Bookmark it in that browser. A
  Safari "Add to Home Screen" shortcut won't have Bluetooth.
- **Android:** Chrome. You can also "Install app" from Chrome's menu.
- **Mac / Windows / Linux / ChromeOS:** Chrome or Edge. Firefox and desktop
  Safari don't support Web Bluetooth.

## Deploy to Cloudflare (free)

The site is a [Cloudflare Worker with static assets](https://developers.cloudflare.com/workers/static-assets/):
`public/` is served as-is, and a tiny Worker (`src/worker.js`) answers the
`/api/*` calls the app makes.

### Option A: connect the GitHub repo (deploys on every push)

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/), go to
   **Workers & Pages → Create → Import a repository**.
2. Pick this repository. Leave the build command empty; the deploy command is
   `npx wrangler deploy` (the default). Cloudflare reads `wrangler.jsonc`.
3. Deploy. You'll get a URL like `https://pax-app.<your-subdomain>.workers.dev`.
   Open `/device` on it. Optionally, add your own domain under the Worker's
   **Settings → Domains & Routes**.

### Option B: deploy from your computer

```sh
npm install
npx wrangler login     # opens a browser to sign in to Cloudflare
npm run deploy
```

### Why not GitHub Pages?

GitHub Pages serves project sites from a sub-path (`/pax-app/`), but the
captured bundle loads everything from `/` and can't be rebuilt. GitHub Pages
also can't run the small API stub. Cloudflare's free tier has neither problem.

## Run locally

```sh
npm run dev            # no install needed; uses only Node.js 20+
```

Then open <http://localhost:8443/device> in Chrome. `localhost` counts as
secure, so Bluetooth works without HTTPS. To test with the real Cloudflare
runtime instead, run `npm install && npm run preview`.

To reach the dev server from your phone on the same network you need HTTPS:

```sh
mkcert -install && mkcert 192.168.1.20      # your computer's LAN IP
HOST=0.0.0.0 SSL_CERT=192.168.1.20.pem SSL_KEY=192.168.1.20-key.pem npm run dev
```

Deploying to Cloudflare is usually easier than this.

## Tests

```sh
npm test               # unit tests for the API stubs and the Worker
npm run test:smoke     # headless browser check against a running `npm run dev`
```

The smoke test uses Playwright (`npm i -g playwright && npx playwright install chromium`).
It stubs out Bluetooth, loads the app on a phone-sized and a desktop-sized
screen, and checks that:

- the device picker renders
- the server-only UI is hidden
- the PAX 3 serial-number flow works
- no images are broken
- nothing is requested from another origin

CI (`.github/workflows/ci.yml`) runs all of this on every push.

## How it works

```
public/                   Everything served to the browser
  index.html              Loads the captured bundle plus our patches
  static/                 PAX's React bundle, captured as-is (don't edit)
  patches.js / .css       Our changes, applied at runtime (see below)
  _headers                Security and caching headers (CSP blocks telemetry)
  manifest.webmanifest    "Install app" support on Android and desktop
src/
  api.js                  Stub responses for PAX's consumer API
  worker.js               Cloudflare Worker: routes /api/* to api.js
scripts/
  dev-server.js           Zero-dependency local server (same behaviour as the Worker)
  smoke.js                Headless browser test
  fetch-media.js          Tries to recover missing product images
test/                     Unit tests (node --test)
wrangler.jsonc            Cloudflare config
```

The React bundle is minified and can't be rebuilt, so every change is made
from outside it:

- **API stubs** (`src/api.js`). The bundle's API base URL was rewritten
  from `https://consumer-service.cf-production.pax.com/api/v1` to `/api/v1`.
  The stubs answer as an anonymous user, report firmware as up to date, and
  return `{}` for anything else, such as analytics.
- **No tracking.** The Content-Security-Policy in `_headers` only allows
  requests to this site, so Bugsnag, Google Tag Manager and Google Maps are
  blocked by the browser. `patches.js` also stubs those calls so the app
  doesn't retry them.
- **UI cleanup** (`patches.css`) hides the navigation to features that needed
  PAX's servers (Explore, Account, FAQ) and the end-of-life banner. Selectors
  use the app's `data-testid` attributes, not its hashed class names.
- **Start-up.** `patches.js` declines the usage-data consent modal, because the
  app won't render until it's answered.
- **Missing images.** The original capture only saved images from the Era Pro
  screens. `patches.js` swaps any missing product photo for one of the same
  device family. Run `npm run fetch-media` to try to download the originals
  from PAX or the Internet Archive.

## Caveats

- Account, sync, "Find my PAX", pod info and firmware updates need PAX's
  servers, so they don't work. Device control over Bluetooth does.
- The app is frozen at the version captured in April 2026.
- Tested end-to-end with a PAX Era Pro. The PAX 3 flow (serial entry and
  pairing screens) passes the automated tests but hasn't been tested on a
  real device yet; PRs welcome.
