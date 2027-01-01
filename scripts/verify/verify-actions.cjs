const { puppeteer, findChrome, BASE, CREDENTIALS } = require('./helpers.cjs');
const CHROME = findChrome();

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
}

(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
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
  const clickText = async (label, scope = 'button') => {
    const hs = await p.$$(scope);
    for (const h of hs) {
      const t = (await h.evaluate((e) => e.innerText.trim()));
      if (t === label) { await h.click(); await new Promise((r) => setTimeout(r, 1400)); return true; }
    }
    return false;
  };
  const closeModal = async () => {
    await p.keyboard.press('Escape');
    await new Promise((r) => setTimeout(r, 700));
    const closers = await p.$$('button');
    for (const h of closers) {
      const t = (await h.evaluate((e) => e.innerText.trim()));
      if (t === 'Close') { await h.click(); await new Promise((r) => setTimeout(r, 800)); break; }
    }
    await new Promise((r) => setTimeout(r, 400));
  };

  // ---------- Dashboard quick actions ----------
  await p.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  let txt = await body();
  check('dashboard shows Total Stock Value (cost based)', /At average cost/i.test(txt));

  for (const [label, expect] of [['New sale', /invoice|product/i], ['New purchase', /product|supplier/i], ['Record payment', /amount|payment/i]]) {
    const opened = await clickText(label);
    let ok = false;
    if (opened) {
      const t = await body();
      ok = expect.test(t);
      await closeModal();
    }
    check(`dashboard "${label}" opens modal`, ok);
  }

  // ---------- Sales row Pay/Return ----------
  await p.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  // The newest invoice may already be settled, so the first row that still
  // has money owed on it is used.
  const saleRow = await p.$$eval('tbody tr', (rows) => {
    const r = rows.find((row) =>
      [...row.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Pay'),
    );
    const target = r ?? rows[0];
    return { text: target.innerText.replace(/\s+/g, ' '), buttons: [...target.querySelectorAll('button')].map((x) => x.innerText.trim()) };
  });
  check('sales row has actions', saleRow.buttons.includes('Pay') && saleRow.buttons.includes('Return'), saleRow.buttons.join(','));

  const invoiceNo = (saleRow.text.match(/INV-[\w-]+/) || saleRow.text.match(/\b[A-Z]{2,}-\d+\b/) || [])[0];
  const clickInFirstPayableRow = async (label) => {
    const clicked = await p.evaluate((lbl) => {
      const row = [...document.querySelectorAll('tbody tr')].find((r) =>
        [...r.querySelectorAll('button')].some((b) => b.innerText.trim() === lbl),
      );
      const btn = row && [...row.querySelectorAll('button')].find((b) => b.innerText.trim() === lbl);
      if (!btn) return false;
      btn.click();
      return true;
    }, label);
    if (clicked) await new Promise((r) => setTimeout(r, 1400));
    return clicked;
  };
  if (await clickInFirstPayableRow('Pay')) {
    const t = await body();
    check('sales Pay prefills the selected invoice', !!invoiceNo && t.includes(invoiceNo), `invoice=${invoiceNo}`);
    await closeModal();
  } else check('sales Pay prefills the selected invoice', false, 'no Pay button');

  if (await clickText('Return', 'tbody tr:first-child button')) {
    const t = await body();
    check('sales Return opens with the selected invoice', !!invoiceNo && t.includes(invoiceNo), `invoice=${invoiceNo}`);
    await closeModal();
  } else check('sales Return opens with the selected invoice', false, 'no Return button');

  if (await clickText('Invoice', 'tbody tr:first-child button')) {
    const t = await body();
    check('sales Invoice print view shows the invoice', !!invoiceNo && t.includes(invoiceNo), `invoice=${invoiceNo}`);
    await closeModal();
  } else check('sales Invoice print view shows the invoice', false, 'no Invoice button');

  // ---------- Purchases row Pay/Return/Bill ----------
  await p.goto(`${BASE}/purchases`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  const purRow = await p.$$eval('tbody tr', (rows) => {
    const r = rows[0];
    return { text: r.innerText.replace(/\s+/g, ' '), buttons: [...r.querySelectorAll('button')].map((x) => x.innerText.trim()) };
  });
  check('purchases row has Bill/Pay/Return', ['Bill', 'Pay', 'Return'].every((x) => purRow.buttons.includes(x)), purRow.buttons.join(','));

  if (await clickText('Bill', 'tbody tr:first-child button')) {
    const t = await body();
    check('purchases Bill print view opens', /bill|purchase|supplier/i.test(t), t.slice(0, 120));
    await closeModal();
  } else check('purchases Bill print view opens', false, 'no Bill button');

  if (await clickText('Pay', 'tbody tr:first-child button')) {
    const t = await body();
    check('purchases Pay opens prefilled', /amount|payment|purchase/i.test(t), t.slice(0, 120));
    await closeModal();
  } else check('purchases Pay opens prefilled', false, 'no Pay button');

  if (await clickText('Return', 'tbody tr:first-child button')) {
    const t = await body();
    check('purchases Return opens', /return|product/i.test(t), t.slice(0, 120));
    await closeModal();
  } else check('purchases Return opens', false, 'no Return button');

  // ---------- Inventory stock adjustment ----------
  await p.goto(`${BASE}/inventory`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  if (await clickText('Adjust stock')) {
    const t = await body();
    check('inventory Adjust stock opens', /adjust|quantity|product/i.test(t), t.slice(0, 120));
    await closeModal();
  } else check('inventory Adjust stock opens', false, 'no button');

  // ---------- Products add form ----------
  await p.goto(`${BASE}/products`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  if (await clickText('Add product')) {
    const t = await body();
    check('products Add form opens', /sku|name|price/i.test(t), t.slice(0, 120));
    await closeModal();
  } else check('products Add form opens', false, 'no button');

  console.log('\nCONSOLE ERRORS:', errs.length);
  errs.slice(0, 8).forEach((e) => console.log('  !', e.slice(0, 220)));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await b.close();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2); });
