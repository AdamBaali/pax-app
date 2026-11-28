// Runtime patches for the self-hosted build.
//
// Loaded as a classic (blocking) script in <head>, so everything here is in
// place before the deferred React bundle runs.
//
// 1. Telemetry: stub out requests to Bugsnag / Google Tag Manager / Google
//    Analytics. The Content-Security-Policy in `_headers` already blocks them;
//    the stubs stop the bundle from logging CSP errors and retrying.
// 2. Consent modal: the app won't render until the "share usage data?" modal
//    is answered, so decline it automatically.
// 3. Missing images: swap in a photo of the same device family.
// 4. Pod switcher: needs PAX's pod catalogue API, so explain instead of breaking.

(() => {
  'use strict';

  // ---- 1. Telemetry -------------------------------------------------------

  const BLOCKED_HOST = /(^|\.)(bugsnag\.com|googletagmanager\.com|google-analytics\.com)$/i;

  const isBlocked = (url) => {
    try {
      return BLOCKED_HOST.test(new URL(String(url), location.href).hostname);
    } catch {
      return false;
    }
  };

  const nativeFetch = window.fetch;
  window.fetch = function fetch(input, init) {
    const url = input instanceof Request ? input.url : input;
    if (isBlocked(url)) return Promise.resolve(new Response(null, { status: 204 }));
    return nativeFetch.call(this, input, init);
  };

  const xhrProto = XMLHttpRequest.prototype;
  const nativeOpen = xhrProto.open;
  const nativeSend = xhrProto.send;
  const blockedXhrs = new WeakSet();
  xhrProto.open = function open(method, url, ...rest) {
    if (isBlocked(url)) blockedXhrs.add(this);
    return nativeOpen.call(this, method, url, ...rest);
  };
  xhrProto.send = function send(body) {
    if (blockedXhrs.has(this)) return undefined;
    return nativeSend.call(this, body);
  };

  if (navigator.sendBeacon) {
    const nativeBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => (isBlocked(url) ? true : nativeBeacon(url, data));
  }

  // The GTM bootstrap injects <script src="https://www.googletagmanager.com/…">.
  const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
  if (srcDescriptor?.set) {
    Object.defineProperty(HTMLScriptElement.prototype, 'src', {
      ...srcDescriptor,
      set(value) {
        if (!isBlocked(value)) srcDescriptor.set.call(this, value);
      },
    });
  }

  // ---- 2. Consent modal ---------------------------------------------------

  const AUTO_ANSWER = [
    { modal: '[data-testid="usage-agreement-modal"]', button: '[data-testid="no-button"]' },
  ];
  const CONSENT_WATCH_MS = 30_000; // The modal only appears during start-up.

  const answerModals = () => {
    for (const { modal, button } of AUTO_ANSWER) {
      document.querySelector(`${modal} ${button}`)?.click();
    }
  };

  const observer = new MutationObserver(answerModals);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), CONSENT_WATCH_MS);

  // ---- 3. Missing product images -----------------------------------------

  // The bundle was captured from a browsing session that only opened the Era
  // Pro screens, so most other product photos are missing from static/media
  // (run `npm run fetch-media` to try to recover them). Rather than show
  // broken images, fall back to a photo of the same product family.
  const IMAGE_FALLBACKS = [
    [/\/static\/media\/(pax3|PAX3)/, '/static/media/pax3_5_burgundy.df4354684708a5a055c3.png'],
    [/\/static\/media\/(EraPro|era-pro|pax-era-pro)/i, '/static/media/erapro.e9ced21cef58370b9789.png'],
    [/\/static\/media\/(era|pax-era)/i, '/static/media/Era.2d5f76ef8e41682d9d03.png'],
  ];

  // `error` doesn't bubble, so listen in the capture phase.
  window.addEventListener(
    'error',
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.paxFallback) return;
      const match = IMAGE_FALLBACKS.find(([pattern]) => pattern.test(img.src));
      if (!match) return;
      img.dataset.paxFallback = 'true'; // Never retry, so a missing fallback can't loop.
      img.src = match[1];
    },
    true,
  );

  // ---- 4. Pod switcher ----------------------------------------------------

  // Capture phase, so React's own handler never sees the click.
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest('[data-testid="pod-switcher"]')) return;
      event.preventDefault();
      event.stopPropagation();
      alert('The pod switcher needs PAX’s servers, so it isn’t available in this version.');
    },
    true,
  );
})();
