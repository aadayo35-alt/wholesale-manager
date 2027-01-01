/**
 * Settlement UI verification for Wholesale Manager (development sandbox only).
 *
 * Drives a real browser through the Phase 2 settlement flows: an advance
 * payment that is applied to an invoice later, a payment that is spread over
 * two invoices, and a payment that is reversed.
 */
const { puppeteer, findChrome, BASE } = require('./helpers.cjs');
const fs = require('fs');

const CHROME = findChrome();
const OUT = '/tmp/shots-settlement';

const EMAIL = 'admin@muzamilwholesale.local';
const PASSWORD = 'ChangeMe123!';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Unique suffix so repeated runs never collide on the unique SKU.
const RUN = Date.now().toString().slice(-6);

async function clickByText(page, text, tag = 'button') {
  const clicked = await page.evaluate(
    (t, sel) => {
      const scope = document.querySelector('[role=dialog]') ?? document;
      const nodes = [...scope.querySelectorAll(sel)];
      const node = nodes.find((n) => n.textContent.trim() === t && n.offsetParent !== null);
      if (!node) return false;
      node.click();
      return true;
    },
    text,
    tag,
  );
  if (!clicked) throw new Error(`Button "${text}" not found`);
  await sleep(700);
}

async function clickContaining(page, text, sel = 'button') {
  const clicked = await page.evaluate(
    (t, s) => {
      const nodes = [...document.querySelectorAll(s)];
      const node = nodes.find((n) => n.textContent.includes(t) && n.offsetParent !== null);
      if (!node) return false;
      node.click();
      return true;
    },
    text,
    sel,
  );
  if (!clicked) throw new Error(`Element containing "${text}" not found`);
  await sleep(700);
}

async function selectByLabel(page, selector, label) {
  const value = await page.evaluate(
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
  await sleep(400);
  return value;
}

async function setInput(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 15000 });
  await page.evaluate(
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
  await sleep(200);
}

/** Creates a sale of the given quantity and returns its invoice number. */
async function makeSale(page, customerName, productName, quantity) {
  await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'New sale');
  await page.waitForSelector('#sale-customer', { timeout: 15000 });
  await selectByLabel(page, '#sale-customer', customerName);
  await page.click('button[id^="sale-product-"]');
  await sleep(900);
  await page.type('input[placeholder="Search products..."]', productName);
  await sleep(1200);
  await clickContaining(page, productName, 'ul button');
  await sleep(600);
  const qtyId = await page.evaluate(() => {
    const input = document.querySelector('input[id^="qty-"]');
    return input ? input.id : null;
  });
  await setInput(page, `#${qtyId}`, String(quantity));
  await setInput(page, '#sale-paid', '0');
  await clickByText(page, 'Save sale');
  await sleep(2000);

  return page.evaluate(() => {
    const row = document.querySelector('tbody tr');
    if (!row) return null;
    const match = row.textContent.match(/MWS-\d{4}-\d+/);
    return match ? match[0] : null;
  });
}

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

  await page.setViewport({ width: 1440, height: 900 });

  // --- Login ---
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.type('#email', EMAIL);
  await page.type('#password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => window.location.pathname === '/', { timeout: 30000 });
  await sleep(2000);

  // ---------------------------------------------------------------- Products
  await page.goto(`${BASE}/products`, { waitUntil: 'networkidle0' });
  await sleep(1200);
  await clickByText(page, 'Add product');
  await page.waitForSelector('#product-name', { timeout: 15000 });
  await setInput(page, '#product-name', 'Settlement Test Oil');
  await setInput(page, '#product-sku', `ST-${RUN}`);
  await setInput(page, '#product-purchase-price', '80');
  await setInput(page, '#product-sale-price', '100');
  await setInput(page, '#product-stock', '50');
  await clickByText(page, 'Add product');
  await sleep(1500);

  // --------------------------------------------------------------- Customers
  await page.goto(`${BASE}/customers`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Add customer');
  await page.waitForSelector('#party-name', { timeout: 15000 });
  await setInput(page, '#party-name', `Settlement Store ${RUN}`);
  await setInput(page, '#party-phone', '03001239999');
  await clickByText(page, 'Add customer');
  await sleep(1500);

  // ------------------------------------------------------------------- Sales
  const firstInvoice = await makeSale(page, `Settlement Store ${RUN}`, 'Settlement Test Oil', 2);
  check('A first invoice is recorded', Boolean(firstInvoice), firstInvoice ?? 'not found');
  const secondInvoice = await makeSale(page, `Settlement Store ${RUN}`, 'Settlement Test Oil', 3);
  check('A second invoice is recorded', Boolean(secondInvoice), secondInvoice ?? 'not found');
  const thirdInvoice = await makeSale(page, `Settlement Store ${RUN}`, 'Settlement Test Oil', 1);
  check('A third invoice is recorded', Boolean(thirdInvoice), thirdInvoice ?? 'not found');

  // ------------------------------------------------- Advance payment (no invoice)
  await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Received');
  await page.waitForSelector('#payment-amount', { timeout: 15000 });
  await selectByLabel(page, '#payment-customer', `Settlement Store ${RUN}`);
  await sleep(1200);
  await setInput(page, '#payment-amount', '100');
  await page.screenshot({ path: `${OUT}/01-advance-form.png`, fullPage: true });
  await clickByText(page, 'Save payment');
  await sleep(2000);

  let bodyText = await page.$eval('body', (el) => el.innerText);
  check(
    'An advance payment is listed as an advance',
    bodyText.includes('advance'),
    'advance badge',
  );
  await page.screenshot({ path: `${OUT}/02-advance-listed.png`, fullPage: true });

  // --------------------------------------------- Apply the advance to an invoice
  const applyClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent.includes('Settlement Store'),
    );
    const btn = row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Apply');
    if (!btn) return false;
    btn.click();
    return true;
  });
  check('The advance payment has an Apply action', applyClicked, 'apply button');
  await sleep(1200);

  const invoiceSelected = await page.evaluate(() => {
    const dialog = document.querySelector('[role=dialog]');
    if (!dialog) return null;
    const cards = [...dialog.querySelectorAll('div.rounded-xl')];
    let target = null;
    let smallest = Infinity;
    for (const card of cards) {
      const settle = [...card.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Settle',
      );
      if (!settle) continue;
      const match = card.textContent.match(/Rs\s*([\d,.]+)\s*due/);
      const due = match ? Number(match[1].replace(/,/g, '')) : Infinity;
      if (due < smallest) {
        smallest = due;
        target = settle;
      }
    }
    if (!target) return false;
    target.click();
    return true;
  });
  check('An open invoice can be picked in the allocation form', invoiceSelected === true, String(invoiceSelected));
  await sleep(600);
  await page.screenshot({ path: `${OUT}/03-allocation-form.png`, fullPage: true });

  await page.screenshot({ path: `${OUT}/03b-before-apply.png`, fullPage: true });
  const dialogText = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    return d ? d.innerText : 'NO DIALOG';
  });
  console.log('DIALOG TEXT:', dialogText.slice(0, 800));
  await clickByText(page, 'Apply money');
  await sleep(2000);
  const appliedRow = await page.evaluate(() => {
    const row = [...document.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent.includes('Settlement Store'),
    );
    return row ? row.textContent : '';
  });
  check(
    'The applied money leaves the payment as an advance',
    !appliedRow.includes('advance'),
    appliedRow.includes('advance') ? 'still an advance' : 'partly applied',
  );
  await page.screenshot({ path: `${OUT}/04-allocation-applied.png`, fullPage: true });

  // ------------------------------------------------ One payment, two invoices
  await clickByText(page, 'Received');
  await page.waitForSelector('#payment-amount', { timeout: 15000 });
  await selectByLabel(page, '#payment-customer', `Settlement Store ${RUN}`);
  await sleep(1200);

  const added = await page.evaluate(() => {
    const select = document.querySelector('#payment-sale');
    if (!select) return 0;
    const options = [...select.options].filter((o) => o.value);
    for (const option of options) {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        'value',
      ).set;
      setter.call(select, option.value);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return options.length;
  });
  check('Both open invoices are offered in the payment form', added >= 2, `${added} invoices`);
  await sleep(800);

  const appliedFields = await page.evaluate(
    () => document.querySelectorAll('input[id^="payment-apply-"]').length,
  );
  check('Every picked invoice gets an amount field', appliedFields >= 2, `${appliedFields} fields`);

  const splitTotal = await page.evaluate(() =>
    [...document.querySelectorAll('input[id^="payment-apply-"]')].reduce(
      (sum, input) => sum + (Number(input.value) || 0),
      0,
    ),
  );
  await setInput(page, '#payment-amount', String(splitTotal));
  await page.screenshot({ path: `${OUT}/05-split-payment-form.png`, fullPage: true });
  await clickByText(page, 'Save payment');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check(
    'A payment over two invoices is recorded without an error',
    !bodyText.includes('could not be recorded') &&
      !bodyText.includes('more than the payment') &&
      !bodyText.includes('outstanding balance'),
    'no error',
  );
  await page.screenshot({ path: `${OUT}/06-split-payment.png`, fullPage: true });

  // --------------------------------------------------------------- Reversal
  const reverseClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent.includes('Settlement Store'),
    );
    const btn = row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Reverse');
    if (!btn) return false;
    btn.click();
    return true;
  });
  check('A payment can be reversed', reverseClicked, 'reverse button');
  await sleep(1000);
  await setInput(page, '#reverse-payment-reason', 'Test reversal');
  await page.screenshot({ path: `${OUT}/07-reverse-form.png`, fullPage: true });
  await page.waitForSelector('#reverse-payment-confirm', { timeout: 15000 });
  await page.click('#reverse-payment-confirm');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('The reversed payment is marked as reversed', bodyText.includes('Reversed'), 'reversed badge');
  await page.screenshot({ path: `${OUT}/08-reversed.png`, fullPage: true });

  // --------------------------------------------------------- Ledger entry type
  await page.goto(`${BASE}/ledger`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await selectByLabel(page, '#ledger-party', `Settlement Store ${RUN}`);
  await sleep(2000);
  const allRows = await page.evaluate(() => document.querySelectorAll('tbody tr').length);

  await selectByLabel(page, '#ledger-entry-type', 'PAYMENT');
  await sleep(2000);
  const paymentRows = await page.evaluate(() => document.querySelectorAll('tbody tr').length);
  const types = await page.evaluate(() =>
    [...document.querySelectorAll('tbody tr')].map((tr) => tr.textContent),
  );
  check(
    'The ledger can be narrowed down to payments only',
    paymentRows <= allRows && types.every((text) => text.includes('PAYMENT')),
    `${paymentRows} of ${allRows} rows`,
  );
  await page.screenshot({ path: `${OUT}/09-ledger-payments.png`, fullPage: true });

  await browser.close();

  // ------------------------------------------------------------------ Report
  console.log('\n=== SETTLEMENT UI VERIFICATION RESULTS ===');
  let passed = 0;
  for (const [name, ok, detail] of results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
    if (ok) passed += 1;
  }
  console.log(`\n${passed}/${results.length} checks passed`);

  const unexpected = consoleErrors.filter(
    (text) => !text.includes('favicon') && !text.includes('Download the React DevTools'),
  );
  if (unexpected.length > 0) {
    console.log('\nConsole errors:');
    for (const text of unexpected) console.log(`  ${text}`);
  } else {
    console.log('\nNo unexpected console errors.');
  }

  process.exit(passed === results.length ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
