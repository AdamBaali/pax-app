#!/usr/bin/env node
// Browser smoke test: loads the app in headless Chromium against a running
// server and checks that it reaches the "Select your device" screen with the
// server-only UI hidden and no third-party requests.
//
//   npm run dev &          # or: npm run preview
//   node scripts/smoke.js [base-url]
//
// Needs Playwright (`npm i -g playwright && npx playwright install chromium`).
// Headless Chromium has no Bluetooth adapter, so a stub `navigator.bluetooth`
// is installed. That exercises everything except the radio itself.

import { createRequire } from 'node:module';

// require() (unlike import) also finds a globally installed Playwright.
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.argv[2] || 'http://localhost:8443';
const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };

const failures = [];
const check = (ok, label) => {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures.push(label);
};

const browser = await chromium.launch();
try {
  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    const page = await browser.newPage({ viewport });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'bluetooth', {
        value: {
          getAvailability: async () => true,
          requestDevice: async () => {
            throw new DOMException('User cancelled', 'NotFoundError');
          },
          addEventListener() {},
          removeEventListener() {},
        },
      });
    });

    const origin = new URL(BASE).origin;
    const foreign = [];
    const errors = [];
    page.on('request', (req) => {
      if (!req.url().startsWith(origin) && !req.url().startsWith('data:')) foreign.push(req.url());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(`${BASE}/device`);
    const picker = page.getByTestId('device-type-PAX_3');
    await picker.waitFor({ timeout: 15_000 }).catch(() => {});

    check(await picker.isVisible(), `${name}: PAX 3 option is shown`);
    check(await page.getByTestId('device-type-ERA_PRO').isVisible(), `${name}: Era Pro option is shown`);
    check(!(await page.getByTestId('eol-banner').isVisible()), `${name}: end-of-life banner is hidden`);
    check(!(await page.getByTestId('explore-nav-link').first().isVisible()), `${name}: Explore link is hidden`);
    check(!(await page.getByTestId('pax-nav-hamburger').isVisible()), `${name}: hamburger menu is hidden`);
    check(foreign.length === 0, `${name}: no third-party requests${foreign.length ? ` (${foreign.join(', ')})` : ''}`);
    check(errors.length === 0, `${name}: no page errors${errors.length ? ` (${errors.join('; ')})` : ''}`);

    // PAX 3 flow: choosing it should ask for the serial number (used for the
    // Bluetooth encryption key), with no broken images on the way.
    await picker.click().catch(() => {});
    await page.getByText(/enter serial number/i).waitFor({ timeout: 5_000 }).catch(() => {});
    check(await page.getByText(/enter serial number/i).isVisible(), `${name}: PAX 3 asks for its serial number`);
    await page.waitForLoadState('networkidle');
    const broken = await page.$$eval('img', (imgs) =>
      imgs.filter((img) => img.complete && img.naturalWidth === 0 && img.getBoundingClientRect().width > 0).map((img) => img.src),
    );
    check(broken.length === 0, `${name}: no broken images${broken.length ? ` (${broken.join(', ')})` : ''}`);

    if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SCREENSHOT_DIR}/${name}.png` });
    await page.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nAll checks passed');
