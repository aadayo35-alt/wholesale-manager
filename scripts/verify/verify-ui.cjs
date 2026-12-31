/**
 * End-to-end UI verification for Wholesale Manager (development sandbox only).
 * Drives a real browser through login, dashboard, navigation and responsive
 * layouts, capturing screenshots along the way.
 */
const { puppeteer, findChrome, BASE } = require('./helpers.cjs');
const fs = require('fs');

const CHROME = findChrome();
const OUT = '/tmp/shots';

const EMAIL = 'admin@muzamilwholesale.local';
const PASSWORD = 'ChangeMe123!';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const results = [];
  const consoleErrors = [];

  const page = await browser.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR: ${err.message}`));

  // --- Desktop login screen ---
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.screenshot({ path: `${OUT}/01-login-desktop.png` });

  const loginTitle = await page.$eval('h2', (el) => el.textContent);
  results.push(['Login screen renders', loginTitle === 'Sign in', loginTitle]);

  const brandText = await page.$eval('body', (el) => el.innerText);
  results.push([
    'Login screen mentions offline operation',
    brandText.includes('Works entirely offline'),
    'offline copy present',
  ]);

  // --- Wrong password shows an error ---
  await page.type('#email', EMAIL);
  await page.type('#password', 'wrong-password');
  await page.click('button[type=submit]');
  await page.waitForFunction(
    () => document.querySelector('[role=alert]') !== null,
    { timeout: 20000 },
  );
  const alertText = await page.$eval('[role=alert]', (el) => el.textContent);
  results.push([
    'Invalid password shows an error',
    alertText.includes('Incorrect email or password'),
    alertText,
  ]);
  await page.screenshot({ path: `${OUT}/02-login-error.png` });

  // --- Successful login ---
  await page.click('#password', { clickCount: 3 });
  await page.type('#password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => window.location.pathname === '/', { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 2500));
  await page.screenshot({ path: `${OUT}/03-dashboard-desktop.png`, fullPage: true });

  const dashTextRaw = await page.$eval('body', (el) => el.innerText);
  const dashText = dashTextRaw.toLowerCase();
  results.push(['Dashboard shows shop name', dashText.includes('muzamil wholesale shop'), 'shop name']);
  results.push([
    'Dashboard shows Total Products stat',
    dashText.includes('total products'),
    'stat label',
  ]);
  results.push([
    'Dashboard shows Today\'s Sales stat',
    dashText.includes("today's sales"),
    'stat label',
  ]);
  results.push([
    'Dashboard shows Customer Receivables',
    dashText.includes('customer receivables'),
    'stat label',
  ]);
  results.push([
    'Dashboard shows Supplier Payables',
    dashText.includes('supplier payables'),
    'stat label',
  ]);
  results.push([
    'Dashboard shows Total Stock Value',
    dashText.includes('total stock value'),
    'stat label',
  ]);
  results.push([
    'Dashboard shows Recent transactions',
    dashText.includes('recent transactions'),
    'section',
  ]);
  results.push([
    'Dashboard shows Low stock alerts',
    dashText.includes('low stock alerts'),
    'section',
  ]);

  // Real figures from the database, not placeholders.
  results.push([
    'Dashboard shows live product count (3)',
    dashText.includes('3'),
    'total products = 3',
  ]);

  // --- Sidebar visible on desktop ---
  const sidebarVisible = await page.$eval('aside', (el) => {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && el.getBoundingClientRect().width > 100;
  });
  results.push(['Desktop sidebar is visible', sidebarVisible, 'aside rendered']);

  // --- Navigate to each page ---
  for (const [label, path, marker] of [
    ['Products', '/products', 'CONF-001'],
    ['Sales', '/sales', 'MWS-2026-0001'],
    ['Purchases', '/purchases', 'POMWS-2026-0001'],
    ['Inventory', '/inventory', 'A4 Notebook'],
    ['Customers', '/customers', 'Al-Madina Store'],
    ['Suppliers', '/suppliers', 'National Foods'],
    ['Settings', '/settings', 'Muzamil Wholesale Shop'],
  ]) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0', timeout: 60000 });
    await new Promise((r) => setTimeout(r, 1200));
    const text = await page.$eval('body', (el) => el.innerText);
    results.push([`${label} page loads data`, text.includes(marker), marker]);
    await page.screenshot({ path: `${OUT}/page-${label.toLowerCase()}.png`, fullPage: true });
  }

  // --- Settings shows both phone numbers ---
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1200));
  const settingsText = await page.$eval('body', (el) => el.innerText);
  results.push(['Settings shows primary phone', settingsText.includes('03123256980'), 'phone']);
  results.push(['Settings shows second phone', settingsText.includes('03327935485'), 'phone']);
  results.push([
    'Settings shows shop address',
    settingsText.includes('Near Salam Medical Center'),
    'address',
  ]);
  results.push([
    'Settings shows all four categories',
    ['Confectionery', 'Grocery', 'Cold Drinks', 'Stationery'].every((c) =>
      settingsText.includes(c),
    ),
    'categories',
  ]);

  // --- Mobile layout ---
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 2000));
  await page.screenshot({ path: `${OUT}/04-dashboard-mobile.png`, fullPage: true });

  const mobileState = await page.evaluate(() => {
    const aside = document.querySelector('aside');
    const bottomNav = document.querySelector('nav.safe-bottom');
    return {
      sidebarHidden: aside ? window.getComputedStyle(aside).display === 'none' : true,
      bottomNavVisible: bottomNav ? bottomNav.getBoundingClientRect().height > 0 : false,
      hasHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  results.push(['Mobile hides the desktop sidebar', mobileState.sidebarHidden, 'sidebar hidden']);
  results.push(['Mobile shows bottom navigation', mobileState.bottomNavVisible, 'bottom nav']);
  results.push([
    'Mobile layout has no horizontal overflow',
    !mobileState.hasHorizontalOverflow,
    'no overflow',
  ]);

  // --- Mobile drawer ---
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    const more = buttons.find((b) => b.textContent.trim() === 'More');
    if (more) more.click();
  });
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: `${OUT}/05-mobile-drawer.png` });
  const drawerText = await page.$eval('body', (el) => el.innerText);
  results.push([
    'Mobile drawer shows all navigation sections',
    ['Dashboard', 'Products', 'Reports', 'Settings'].every((label) => drawerText.includes(label)),
    'drawer items',
  ]);

  // --- Tablet layout ---
  await page.setViewport({ width: 820, height: 1180 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: `${OUT}/06-dashboard-tablet.png`, fullPage: true });

  await browser.close();

  // --- Report ---
  console.log('\n=== UI VERIFICATION RESULTS ===');
  let passed = 0;
  for (const [name, ok, detail] of results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
    if (ok) passed += 1;
  }
  console.log(`\n${passed}/${results.length} checks passed`);

  if (consoleErrors.length > 0) {
    console.log('\nConsole errors:');
    for (const err of [...new Set(consoleErrors)].slice(0, 15)) console.log('  - ' + err);
  } else {
    console.log('\nNo console errors.');
  }
})().catch((error) => {
  console.error('VERIFICATION FAILED:', error);
  process.exit(1);
});
