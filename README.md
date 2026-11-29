# PAX Control (self-hosted PAX web app)

Control your PAX vaporizer from a browser over Bluetooth: temperature, heating
profiles, brightness, haptics, device lock and so on. PAX shut down its own web
app (`web-app.pax.com`) in 2026. This repo keeps a copy of it running as a
fully static website, with the PAX servers it relied on stubbed out inside the
page and all third-party tracking removed. Host it for free on GitHub Pages or
Cloudflare.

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
  and open the site's `/device` page in it. Bookmark it in that browser. A
  Safari "Add to Home Screen" shortcut won't have Bluetooth.
- **Android:** Chrome. You can also "Install app" from Chrome's menu.
- **Mac / Windows / Linux / ChromeOS:** Chrome or Edge. Firefox and desktop
  Safari don't support Web Bluetooth.

## Put it online with GitHub Pages (free, works from a phone)

The workflow in `.github/workflows/pages.yml` publishes the site on every push
to `master`. One-time setup, all in the GitHub website:

1. If this repo is a fork, open the **Actions** tab and enable workflows.
2. **Settings → Pages → Build and deployment → Source:** choose **GitHub Actions**.
3. Merge into `master` (or run **Actions → Deploy to GitHub Pages → Run workflow**).

The site is then at `https://<your-username>.github.io/pax-app/device`.

## Or use Cloudflare

The same `public/` folder deploys to Cloudflare as-is (`wrangler.jsonc`):

- **From the dashboard:** Workers & Pages → Create → Import a repository → pick
  this repo. Leave the build command empty; the deploy command is
  `npx wrangler deploy`.
- **From a computer:** `npm install && npx wrangler login && npm run deploy`.

## Run locally

```sh
npm run dev            # no install needed; uses only Node.js 20+
```

Then open <http://localhost:8443/device> in Chrome. `localhost` counts as
secure, so Bluetooth works without HTTPS.

To check the GitHub Pages version locally:

```sh
npm run build -- --base /pax-app/ --out _site
node scripts/dev-server.js --dir _site --base /pax-app/
# open http://localhost:8443/pax-app/device
```

## Tests

```sh
npm test                                   # unit tests
npm run test:smoke                         # browser check against `npm run dev`
npm run test:smoke -- http://localhost:8443/pax-app   # ...or against a Pages build
```

The smoke test uses Playwright (`npm i -g playwright && npx playwright install chromium`).
It stubs out Bluetooth, loads the app on a phone-sized and a desktop-sized
screen, and checks that:

- the device picker renders
- the server-only UI is hidden
- the PAX 3 serial-number flow works
- deep links survive a reload
- no images are broken
- nothing leaves the page: no third-party requests and no API calls on the network

CI (`.github/workflows/ci.yml`) runs all of it on every push, for both the
root and the `/pax-app/` layouts.

## How it works

```
public/                   The whole site; serve it from any static host
  index.html              Loads our scripts, then the captured bundle
  static/                 PAX's React bundle (see "Bundle patches" below)
  offline-api.js          Answers the app's PAX API calls inside the page
  patches.js / .css       Base path, tracking blockers, UI cleanup
  _headers                Extra headers and caching (Cloudflare only)
  manifest.webmanifest    "Install app" support on Android and desktop
scripts/
  build.js                Copy of public/ for a sub-path (GitHub Pages)
  dev-server.js           Zero-dependency local server
  smoke.js                Headless browser test
  fetch-media.js          Tries to recover missing product images
test/                     Unit tests (node --test)
```

The React bundle is minified and can't be rebuilt, so nearly every change is
made from outside it:

- **No server.** `offline-api.js` intercepts the app's calls to `/api/v1/*`
  (axios over XHR, plus `fetch`) and answers them in the browser: an
  anonymous user, firmware always "up to date", and `{}` for anything else,
  such as analytics. That's why plain static hosting works.
- **Any base path.** `patches.js` works out where the site is hosted (`/` or
  `/pax-app/`) from its own URL and hands that to the bundle.
  `scripts/build.js` adds the base to `index.html` links and writes
  `404.html` so deep links work on GitHub Pages.
- **No tracking.** The Content-Security-Policy in `index.html` only allows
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

### Bundle patches

Three small, deliberate edits to `static/js/main.54fae5f0.js` and one to
`static/css/main.fa6451f6.css`:

| What | Before | After |
| --- | --- | --- |
| API base URL | `https://consumer-service.cf-production.pax.com/api/v1` | `/api/v1` |
| Webpack public path | `n.p="/"` | `n.p=window.__PAX_BASE__\|\|"/"` |
| Router base | `createBrowserHistory(t.props)` | `createBrowserHistory(Object.assign({basename:window.__PAX_BASENAME__},t.props))` |
| CSS font URLs | `url(/static/media/…)` | `url(../media/…)` |

## Caveats

- Account, sync, "Find my PAX", pod info and firmware updates need PAX's
  servers, so they don't work. Device control over Bluetooth does.
- The app is frozen at the version captured in April 2026.
- Tested end-to-end with a PAX Era Pro. The PAX 3 flow (serial entry and
  pairing screens) passes the automated tests but hasn't been tested on a
  real device yet; PRs welcome.
