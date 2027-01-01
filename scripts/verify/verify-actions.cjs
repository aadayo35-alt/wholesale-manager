const { puppeteer, findChrome, BASE, CREDENTIALS } = require('./helpers.cjs');
const CHROME = findChrome();

const results = [];
function check(name, ok, extra = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
}

/**
 * Creates an invoice of the script's own and leaves it unpaid, so the checks
 * that need an invoice with money owed on it never depend on the data that
 * happens to be in the shop.
 *
 * Returns the invoice number.
 */
async function createUnpaidSale(p) {
  const run = Date.now().toString().slice(-6);
  const productName = `Actions Test Product ${run}`;
  const customerName = `Actions Test Customer ${run}`;

  const setInput = async (selector, value) => {
    await p.waitForSelector(selector, { timeout: 15000 });
    await p.evaluate(
      (sel, val) => {
        const el = document.querySelector(sel);
        const proto =
          el.tagName === 'SELECT'
            ? window.HTMLSelectElement.prototype
            : el.tagName === 'TEXTAREA'
              ? window.HTMLTextAreaElement.prototype
              : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      },
      selector,
      value,
    );
    await new Promise((r) => setTimeout(r, 200));
  };

  // The click is limited to the open dialog, so the toolbar button behind the
  // dialog is never clicked by accident.
  const clickText = async (label) => {
    const clicked = await p.evaluate((lbl) => {
      const scope = document.querySelector('[role=dialog]') ?? document;
      const node = [...scope.querySelectorAll('button')].find(
        (b) => b.innerText.trim() === lbl && b.offsetParent !== null,
      );
      if (!node) return false;
      node.click();
      return true;
    }, label);
    if (clicked) await new Promise((r) => setTimeout(r, 1400));
    return clicked;
  };

  const selectByLabel = async (selector, label) => {
    const value = await p.evaluate(
      (sel, lbl) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const option = [...el.options].find((o) => o.textContent.includes(lbl));
        if (!option) return null;
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLSelectElement.prototype,
          'value',
        ).set;
        setter.call(el, option.value);
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return option.value;
      },
      selector,
      label,
    );
    await new Promise((r) => setTimeout(r, 400));
    return value;
  };

  // A product of its own, so the stock of the shop is not touched.
  await p.goto(`${BASE}/products`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1200));
  await clickText('Add product');
  await p.waitForSelector('#product-name', { timeout: 15000 });
  await setInput('#product-name', productName);
  await setInput('#product-sku', `ACT-${run}`);
  await setInput('#product-purchase-price', '80');
  await setInput('#product-sale-price', '100');
  await setInput('#product-stock', '20');
  await clickText('Add product');
  await new Promise((r) => setTimeout(r, 1500));

  // A customer of its own.
  await p.goto(`${BASE}/customers`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1000));
  await clickText('Add customer');
  await p.waitForSelector('#party-name', { timeout: 15000 });
  await setInput('#party-name', customerName);
  await setInput('#party-phone', '03009998888');
  await clickText('Add customer');
  await new Promise((r) => setTimeout(r, 1500));

  // The invoice itself, with nothing paid on it.
  await p.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1200));
  await clickText('New sale');
  await p.waitForSelector('#sale-customer', { timeout: 15000 });
  await selectByLabel('#sale-customer', customerName);
  await p.click('button[id^="sale-product-"]');
  await new Promise((r) => setTimeout(r, 900));
  await p.evaluate((name) => {
    const dialog = document.querySelector('[role=dialog]');
    const input = dialog
      ? dialog.querySelector('input[placeholder="Search products..."]')
      : null;
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, name);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, productName);
  await new Promise((r) => setTimeout(r, 1500));
  const picked = await p.evaluate((name) => {
    const dialog = document.querySelector('[role=dialog]');
    const scope = dialog ?? document;
    const btn = [...scope.querySelectorAll('ul button')].find((b) =>
      b.innerText.includes(name),
    );
    if (!btn) return false;
    btn.click();
    return true;
  }, productName);
  if (!picked) throw new Error(`The product ${productName} could not be picked`);
  await new Promise((r) => setTimeout(r, 600));
  const qtyId = await p.evaluate(() => {
    const input = document.querySelector('input[id^="qty-"]');
    return input ? input.id : null;
  });
  await setInput(`#${qtyId}`, '1');
  // Nothing is paid, so the invoice still has money owed on it.
  await setInput('#sale-paid', '0');
  await clickText('Save sale');
  await new Promise((r) => setTimeout(r, 2000));

  const invoiceNo = await p.evaluate((name) => {
    const row = [...document.querySelectorAll('tbody tr')].find((tr) =>
      tr.innerText.includes(name),
    );
    if (!row) return null;
    const match = row.innerText.match(/\b[A-Z]{2,}-\d{4}-\d+\b/);
    return match ? match[0] : null;
  }, customerName);

  if (!invoiceNo) throw new Error('The invoice of the script could not be found');
  return invoiceNo;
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
  // The script makes its own invoice and leaves it unpaid, so the check does
  // not depend on what happens to be in the shop already.
  const ownInvoiceNo = await createUnpaidSale(p);

  await p.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 1500));
  const saleRow = await p.$$eval('tbody tr', (rows, own) => {
    const r = rows.find((row) => row.innerText.includes(own));
    const target = r ?? rows[0];
    return { text: target.innerText.replace(/\s+/g, ' '), buttons: [...target.querySelectorAll('button')].map((x) => x.innerText.trim()) };
  }, ownInvoiceNo);
  check('sales row has actions', saleRow.buttons.includes('Pay') && saleRow.buttons.includes('Return'), saleRow.buttons.join(','));

  const invoiceNo = (saleRow.text.match(/INV-[\w-]+/) || saleRow.text.match(/\b[A-Z]{2,}-\d+\b/) || [])[0];
  const clickInOwnRow = async (label) => {
    const clicked = await p.evaluate((lbl, own) => {
      const row = [...document.querySelectorAll('tbody tr')].find((r) =>
        r.innerText.includes(own),
      );
      const btn = row && [...row.querySelectorAll('button')].find((b) => b.innerText.trim() === lbl);
      if (!btn) return false;
      btn.click();
      return true;
    }, label, ownInvoiceNo);
    if (clicked) await new Promise((r) => setTimeout(r, 1400));
    return clicked;
  };
  if (await clickInOwnRow('Pay')) {
    const t = await body();
    check('sales Pay prefills the selected invoice', !!invoiceNo && t.includes(invoiceNo), `invoice=${invoiceNo}`);
    await closeModal();
  } else check('sales Pay prefills the selected invoice', false, 'no Pay button');

  if (await clickInOwnRow('Return')) {
    const t = await body();
    check('sales Return opens with the selected invoice', !!invoiceNo && t.includes(invoiceNo), `invoice=${invoiceNo}`);
    await closeModal();
  } else check('sales Return opens with the selected invoice', false, 'no Return button');

  if (await clickInOwnRow('Invoice')) {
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
