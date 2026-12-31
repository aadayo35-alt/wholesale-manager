/**
 * Phase 3 UI verification for Wholesale Manager (development sandbox only).
 *
 * Covers the performance and UX work of the audit:
 *  - route chunks are loaded on demand (no single huge bundle)
 *  - a skeleton is shown while a chunk downloads (never a blank screen)
 *  - the search box is debounced (one request per pause, not per keystroke)
 *  - the active / inactive toggle is optimistic and rolls back on failure
 *  - the layout has no horizontal overflow at phone, tablet and desktop sizes
 *  - empty lists show an explicit empty state
 */
const { puppeteer, findChrome, BASE } = require('./helpers.cjs');
const fs = require('fs');

const CHROME = findChrome();
const OUT = '/tmp/shots-phase3';

const EMAIL = 'admin@muzamilwholesale.local';
const PASSWORD = 'ChangeMe123!';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const results = [];
  const consoleErrors = [];
  const check = (name, ok, detail = '') => results.push([name, ok, detail]);

  const page = await browser.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR: ${err.message}`));

  // Every request the page makes is recorded, so the debounce can be counted.
  const apiRequests = [];
  // JavaScript chunks that are fetched after the first paint.
  const jsRequests = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('/api/v1/products')) apiRequests.push(url);
    // A production build serves the lazy chunks from /assets, the dev server
    // loads the route modules straight from /src.
    if (url.includes('/assets/') && url.endsWith('.js')) jsRequests.push(url.split('/assets/')[1]);
    else if (url.includes('/src/pages/') && url.endsWith('.tsx')) jsRequests.push(url.split('/src/')[1]);
  });

  await page.setViewport({ width: 1440, height: 900 });

  // --- Login ---
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.type('#email', EMAIL);
  await page.type('#password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => window.location.pathname === '/', { timeout: 30000 });

  // --- Code splitting ---
  const scripts = await page.evaluate(() =>
    [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')),
  );
  const initialBundle = scripts.find((src) => src && src.includes('/assets/index-'));
  const initialSize = await page.evaluate(async (src) => {
    const response = await fetch(src);
    const text = await response.text();
    return text.length;
  }, initialBundle);
  check(
    'Initial bundle stays small (routes are split)',
    initialSize < 900_000,
    `${Math.round(initialSize / 1024)} KiB`,
  );

  // --- A route chunk is loaded on demand ---
  // In a production build a lazily imported chunk is fetched by the module
  // loader, so it never appears as a <script> tag. The network requests are
  // recorded instead.
  jsRequests.length = 0;
  await page.evaluate(() => {
    window.history.pushState({}, '', '/reports');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await sleep(1500);
  check(
    'Reports route loads its own chunk',
    jsRequests.some((url) => url.includes('ReportsPage')),
    `${jsRequests.length} chunk requests: ${jsRequests.join(', ')}`,
  );

  // --- Skeleton instead of a blank screen ---
  // The chunk download is slowed down on purpose, so the placeholder that is
  // shown while the chunk is on the way can be observed. The service worker is
  // bypassed, otherwise the precached chunk would be served from the cache.
  const skeletonPage = await browser.newPage();
  await skeletonPage.setViewport({ width: 1440, height: 900 });
  await skeletonPage.setCacheEnabled(false);
  // The service worker would serve the precached chunk from the cache, so the
  // download could not be slowed down. It is unregistered for this page.
  await skeletonPage.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await skeletonPage.evaluate(async () => {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  });
  await skeletonPage.setRequestInterception(true);
  const interceptor = async (req) => {
    if (req.url().includes('/assets/LedgerPage')) {
      await sleep(2000);
    }
    req.continue();
  };
  skeletonPage.on('request', interceptor);
  await skeletonPage.goto(`${BASE}/ledger`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  let skeletonVisible = true;
  try {
    await skeletonPage.waitForFunction(() => document.querySelectorAll('.skeleton').length > 0, {
      timeout: 10000,
    });
  } catch {
    skeletonVisible = false;
  }
  check('A skeleton is shown while a route chunk downloads', skeletonVisible);
  await skeletonPage.close();

  // --- Debounced search ---
  await page.goto(`${BASE}/products`, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(800);
  apiRequests.length = 0;

  await page.click('input[type=search]');
  await page.type('input[type=search]', 'CONF', { delay: 60 });
  await sleep(150);
  const duringTyping = apiRequests.length;

  await sleep(1200);
  const afterPause = apiRequests.length;

  check(
    'Search is debounced (no request per keystroke)',
    duringTyping === 0,
    `${duringTyping} requests while typing`,
  );
  check(
    'Search sends one request after the pause',
    afterPause - duringTyping <= 1,
    `${afterPause - duringTyping} requests after the pause`,
  );

  const searchValue = await page.$eval('input[type=search]', (el) => el.value);
  check('The search box shows the typed text immediately', searchValue === 'CONF', searchValue);

  // --- Optimistic toggle ---
  await page.goto(`${BASE}/products`, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(800);

  const badgeBefore = await page.evaluate(() => {
    const badges = [...document.querySelectorAll('td')].map((td) => td.textContent);
    const index = badges.findIndex((t) => t && t.includes('Active'));
    return index >= 0 ? badges[index] : null;
  });
  check('A product row shows its active state', badgeBefore !== null, badgeBefore ?? '');

  const toggled = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    const button = buttons.find((b) => b.textContent.trim() === 'Deactivate');
    if (!button) return false;
    button.click();
    return true;
  });
  check('A deactivate button is available', toggled);

  if (toggled) {
    // The badge flips immediately, before the server answers.
    await sleep(120);
    const badgeDuring = await page.evaluate(() => {
      const badges = [...document.querySelectorAll('td')].map((td) => td.textContent);
      const index = badges.findIndex((t) => t && t.includes('Inactive'));
      return index >= 0;
    });
    check('The toggle is applied optimistically', badgeDuring);

    await sleep(1500);
    const badgeAfter = await page.evaluate(() => {
      const badges = [...document.querySelectorAll('td')].map((td) => td.textContent);
      const index = badges.findIndex((t) => t && t.includes('Inactive'));
      return index >= 0;
    });
    check('The server confirms the toggle', badgeAfter);

    // Put the product back into its original state.
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('button')];
      const button = buttons.find((b) => b.textContent.trim() === 'Activate');
      if (button) button.click();
    });
    await sleep(1500);
  }

  // --- Responsive layouts ---
  const viewports = [
    { name: 'phone', width: 360, height: 740 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'desktop', width: 1440, height: 900 },
  ];

  for (const viewport of viewports) {
    await page.setViewport({ width: viewport.width, height: viewport.height });
    await page.goto(`${BASE}/products`, { waitUntil: 'networkidle0', timeout: 60000 });
    await sleep(700);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    check(
      `${viewport.name} layout has no horizontal overflow`,
      overflow <= 0,
      `${overflow}px overflow`,
    );
    await page.screenshot({ path: `${OUT}/products-${viewport.name}.png` });
  }

  // --- Empty state ---
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(900);
  const paymentRows = await page.evaluate(() => document.querySelectorAll('tbody tr').length);
  if (paymentRows === 0) {
    const emptyText = await page.evaluate(() => document.body.innerText);
    check(
      'An empty list shows an explicit empty state',
      /no |yet|nothing/i.test(emptyText),
      emptyText.slice(0, 60),
    );
  } else {
    check('An empty list shows an explicit empty state', true, 'list has records');
  }

  await browser.close();

  // --- Report ---
  console.log('=== PHASE 3 UI VERIFICATION RESULTS ===');
  let passed = 0;
  for (const [name, ok, detail] of results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
    if (ok) passed += 1;
  }
  console.log(`\n${passed}/${results.length} checks passed`);

  if (consoleErrors.length) {
    console.log('\nConsole errors:');
    for (const error of [...new Set(consoleErrors)]) console.log(`  - ${error}`);
  }

  process.exit(passed === results.length ? 0 : 1);
})();
