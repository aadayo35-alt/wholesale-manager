const { puppeteer, findChrome, BASE, CREDENTIALS } = require('./helpers.cjs');

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
}

const TEMP_PREFIX = 'ZZ Pagetest';
const TEMP_COUNT = 30;

(async () => {
  const b = await puppeteer.launch({
    executablePath: findChrome(),
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const p = await b.newPage();
  const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  await p.setViewport({ width: 1440, height: 900 });

  await p.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 60000 });
  await p.waitForSelector('#email');
  await p.type('#email', CREDENTIALS.email);
  await p.type('#password', CREDENTIALS.password);
  await p.click('button[type=submit]');
  await p.waitForFunction(() => location.pathname === '/', { timeout: 60000 });

  const body = () => p.$eval('main', (e) => e.innerText.replace(/\s+/g, ' '));
  const api = async (u, opts) => p.evaluate(async (u, o) => {
    const res = await fetch(u, { credentials: 'include', ...(o || {}) });
    const t = await res.text();
    try { return JSON.parse(t); } catch { return t; }
  }, u, opts);

  // ---------- create temp products so the list has more than one page ----------
  const made = [];
  for (let i = 1; i <= TEMP_COUNT; i++) {
    const r = await api('/api/v1/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `${TEMP_PREFIX} ${i}`, sku: `ZZP-${Date.now()}-${i}`, unit: 'PIECE',
        purchasePrice: 10, salePrice: 15, stockQuantity: 5, reorderLevel: 2,
      }),
    });
    const id = r?.data?.id ?? r?.id;
    if (id) made.push(id);
  }
  check('created temp products for pagination test', made.length === TEMP_COUNT, `made=${made.length}`);

  // ---------- Products pagination ----------
  await p.goto(`${BASE}/products`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  let txt = await body();
  const p1 = /Showing (\d+)-(\d+) of (\d+)/.exec(txt);
  check('products pagination visible', !!p1, p1 ? p1[0] : txt.slice(0, 120));
  check('products page1 shows 25 rows', p1 && Number(p1[2]) - Number(p1[1]) + 1 === 25, p1 && p1[0]);
  const rowsP1 = await p.$$eval('tbody tr', (r) => r.length);
  check('products renders 25 rows', rowsP1 === 25, `rows=${rowsP1}`);

  const nextBtn = await p.$$('button[aria-label="Next page"]');
  if (nextBtn.length) {
    await nextBtn[0].click();
    await new Promise((r) => setTimeout(r, 1500));
    txt = await body();
    const p2 = /Showing (\d+)-(\d+) of (\d+)/.exec(txt);
    check('products next page works', !!p2 && Number(p2[1]) === 26, p2 && p2[0]);
    check('products page indicator updated', /\b2 \/ \d+/.test(txt), (txt.match(/\d+ \/ \d+/) || [])[0]);
  } else check('products next page works', false, 'no next button');

  // ---------- Inventory pagination ----------
  await p.goto(`${BASE}/inventory`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  txt = await body();
  const ip = /Showing (\d+)-(\d+) of (\d+)/.exec(txt);
  check('inventory pagination visible', !!ip, ip ? ip[0] : txt.slice(0, 150));

  // ---------- Inventory search ----------
  await p.type('input[type=search], input[placeholder*="Search" i]', TEMP_PREFIX);
  await new Promise((r) => setTimeout(r, 1600));
  const invRows = await p.$$eval('tbody tr', (r) => r.length);
  const invText = await p.$$eval('tbody tr', (rows) => rows.map((r) => r.innerText).join(' '));
  check(
    'inventory search filters to the temp products',
    invRows === 25 && invText.includes(TEMP_PREFIX) && !invText.includes('Cola 1.5L'),
    `rows=${invRows}`,
  );

  // ---------- Inventory low stock filter ----------
  await p.click('input[type=search], input[placeholder*="Search" i]', { clickCount: 3 });
  await p.keyboard.press('Backspace');
  await new Promise((r) => setTimeout(r, 1200));
  for (const h of await p.$$('button')) {
    if ((await h.evaluate((e) => e.innerText.trim())) === 'Low stock only') { await h.click(); break; }
  }
  await new Promise((r) => setTimeout(r, 1500));
  const lowRows = await p.$$eval('tbody tr', (r) => r.length);
  const lowText = await p.$$eval('tbody tr', (rows) => rows.map((r) => r.innerText).join(' '));
  check(
    'inventory low stock filter shows only low stock rows',
    lowRows > 0 && !/In stock/.test(lowText) && /Low stock/.test(lowText),
    `rows=${lowRows}`,
  );

  // ---------- cleanup ----------
  // The delete endpoint only deactivates a product, so the rows are removed
  // from the database by the cleanup script that ships with the server.
  for (const id of made) {
    await api(`/api/v1/products/${id}`, { method: 'DELETE' });
  }
  const { execFileSync } = require('child_process');
  try {
    // The cleanup runs against the same isolated database as the check.
    execFileSync('bun', ['run', '--cwd', 'apps/server', 'db:cleanup-demo', '--execute'], {
      cwd: require('path').resolve(__dirname, '../..'),
      stdio: 'ignore',
    });
  } catch (error) {
    console.log('  cleanup script failed:', error.message);
  }
  const after = await api(`/api/v1/products?search=${encodeURIComponent(TEMP_PREFIX)}&pageSize=5`);
  check('temp products cleaned up', (after?.data?.total ?? 0) === 0, `total=${after?.data?.total}`);

  console.log('\nCONSOLE ERRORS:', errs.length);
  errs.slice(0, 8).forEach((e) => console.log('  !', e.slice(0, 220)));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
