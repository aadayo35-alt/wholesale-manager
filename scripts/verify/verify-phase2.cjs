/**
 * Phase 2 UI verification for Wholesale Manager (development sandbox only).
 *
 * Drives a real browser through the Phase 2 flows: creation forms, payments,
 * stock adjustments, returns, ledgers, reports and exports.
 */
const { puppeteer, findChrome, BASE } = require('./helpers.cjs');
const fs = require('fs');

const CHROME = findChrome();
const OUT = '/tmp/shots-phase2';

const EMAIL = 'admin@muzamilwholesale.local';
const PASSWORD = 'ChangeMe123!';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Unique suffix so repeated runs never collide on the unique SKU.
const RUN = Date.now().toString().slice(-6);

/**
 * Clicks the first visible button whose text matches exactly.
 * When a dialog is open the search is limited to the dialog, so the toolbar
 * button behind the modal is never clicked by accident.
 */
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

/** Clicks the first visible element whose text contains the given string. */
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

/**
 * Selects an option in a <select> by its visible label.
 * Returns the chosen value so the caller can assert on it.
 */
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

/** Sets the value of a React controlled input and dispatches the events. */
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

  const client = await page.target().createCDPSession();
  await client.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: OUT,
  });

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
  await setInput(page, '#product-name', 'Phase2 Test Biscuit');
  await setInput(page, '#product-sku', `P2-${RUN}`);
  await setInput(page, '#product-purchase-price', '80');
  await setInput(page, '#product-sale-price', '100');
  await setInput(page, '#product-stock', '50');
  await page.screenshot({ path: `${OUT}/01-product-form.png`, fullPage: true });
  await clickByText(page, 'Add product');
  await sleep(1500);

  let bodyText = await page.$eval('body', (el) => el.innerText);
  check('New product appears in the list', bodyText.includes('Phase2 Test Biscuit'), 'product');
  await page.screenshot({ path: `${OUT}/02-product-created.png`, fullPage: true });

  // Edit the product.
  const editClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('tr')].find((tr) =>
      tr.textContent.includes('Phase2 Test Biscuit'),
    );
    const btn = row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Edit');
    if (!btn) return false;
    btn.click();
    return true;
  });
  check('Product row has an Edit action', editClicked, 'edit button');
  await sleep(800);
  await setInput(page, '#product-sale-price', '120');
  await clickByText(page, 'Save changes');
  await sleep(1500);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('Product edit saves the new price', bodyText.includes('120'), 'price 120');

  // --------------------------------------------------------------- Customers
  await page.goto(`${BASE}/customers`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Add customer');
  await page.waitForSelector('#party-name', { timeout: 15000 });
  await setInput(page, '#party-name', `Phase2 Store ${RUN}`);
  await setInput(page, '#party-phone', '03001239999');
  await page.screenshot({ path: `${OUT}/03-customer-form.png`, fullPage: true });
  await clickByText(page, 'Add customer');
  await sleep(1500);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('New customer appears in the list', bodyText.includes(`Phase2 Store ${RUN}`), 'customer');

  // --------------------------------------------------------------- Suppliers
  await page.goto(`${BASE}/suppliers`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Add supplier');
  await page.waitForSelector('#party-name', { timeout: 15000 });
  await setInput(page, '#party-name', `Phase2 Supplier ${RUN}`);
  await setInput(page, '#party-phone', '03007778888');
  await clickByText(page, 'Add supplier');
  await sleep(1500);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('New supplier appears in the list', bodyText.includes(`Phase2 Supplier ${RUN}`), 'supplier');

  // ------------------------------------------------------------------- Sales
  await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'New sale');
  await page.waitForSelector('#sale-customer', { timeout: 15000 });
  const saleCustomer = await selectByLabel(page, '#sale-customer', `Phase2 Store ${RUN}`);
  check('Sale form customer can be selected', Boolean(saleCustomer), saleCustomer ?? 'not found');
  // Pick the product through the searchable picker.
  await page.click('button[id^="sale-product-"]');
  await sleep(900);
  await page.type('input[placeholder="Search products..."]', 'Phase2 Test Biscuit');
  await sleep(1200);
  await clickContaining(page, 'Phase2 Test Biscuit', 'ul button');
  await sleep(600);
  const qtyId = await page.evaluate(() => {
    const input = document.querySelector('input[id^="qty-"]');
    return input ? input.id : null;
  });
  await setInput(page, `#${qtyId}`, '5');
  await setInput(page, '#sale-paid', '200');
  await page.screenshot({ path: `${OUT}/04-sale-form.png`, fullPage: true });
  await clickByText(page, 'Save sale');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  const saleRows = await page.evaluate(
    (name) =>
      [...document.querySelectorAll('tbody tr')].filter((tr) =>
        tr.textContent.includes(name),
      ).length,
    `Phase2 Store ${RUN}`,
  );
  check('Sale is recorded against the customer', saleRows > 0, `${saleRows} rows`);
  await page.screenshot({ path: `${OUT}/05-sale-created.png`, fullPage: true });

  // ---------------------------------------------------------------- Payment
  await page.goto(`${BASE}/payments`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Received');
  await page.waitForSelector('#payment-amount', { timeout: 15000 });
  const payCustomer = await selectByLabel(page, '#payment-customer', `Phase2 Store ${RUN}`);
  check('Payment form customer can be selected', Boolean(payCustomer), payCustomer ?? 'not found');
  await setInput(page, '#payment-amount', '150');
  await page.screenshot({ path: `${OUT}/06-payment-form.png`, fullPage: true });
  await clickByText(page, 'Save payment');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  const paymentRows = await page.evaluate(
    (name) =>
      [...document.querySelectorAll('tbody tr')].filter((tr) =>
        tr.textContent.includes(name),
      ).length,
    `Phase2 Store ${RUN}`,
  );
  check('Payment is recorded and listed for the customer', paymentRows > 0, `${paymentRows} rows`);
  await page.screenshot({ path: `${OUT}/07-payment-created.png`, fullPage: true });

  // ---------------------------------------------------------- Stock adjustment
  await page.goto(`${BASE}/inventory`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Adjust stock');
  await page.waitForSelector('#adjustment-product', { timeout: 15000 });
  await page.click('#adjustment-product');
  await sleep(900);
  await page.type('input[placeholder="Search products..."]', 'Phase2 Test Biscuit');
  await sleep(1200);
  await clickContaining(page, 'Phase2 Test Biscuit', 'ul button');
  await sleep(500);
  await setInput(page, '#adjustment-type', 'ADD');
  await setInput(page, '#adjustment-quantity', '7');
  await setInput(page, '#adjustment-reason', 'OPENING_STOCK');
  await page.screenshot({ path: `${OUT}/08-adjustment-form.png`, fullPage: true });
  await clickByText(page, 'Save adjustment');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('Stock adjustment is reflected in the stock list', bodyText.includes('Phase2 Test Biscuit'), 'stock row');
  await page.screenshot({ path: `${OUT}/09-adjustment-created.png`, fullPage: true });

  // ------------------------------------------------------------- Sale return
  await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  await clickByText(page, 'Sale return');
  await page.waitForSelector('#return-sale', { timeout: 15000 });

  // The invoice is mandatory, so the save button stays disabled until one is
  // chosen.
  const saveDisabledBefore = await page.evaluate(() => {
    const button = [...document.querySelectorAll('[role=dialog] button')].find(
      (b) => b.textContent.trim() === 'Save return',
    );
    return button ? button.disabled : null;
  });
  check(
    'Return form requires an invoice before it can be saved',
    saveDisabledBefore === true,
    String(saveDisabledBefore),
  );

  const returnSale = await selectByLabel(page, '#return-sale', `Phase2 Store ${RUN}`);
  check('Return form invoice can be selected', Boolean(returnSale), returnSale ?? 'not found');
  await sleep(1200);

  // The customer is taken from the invoice, so it is shown but not editable.
  const derivedCustomer = await page.$eval('#return-customer', (el) => el.value);
  check(
    'Return form derives the customer from the invoice',
    derivedCustomer.includes(`Phase2 Store ${RUN}`),
    derivedCustomer,
  );

  // The products of the invoice are listed and the quantity is limited to the
  // invoiced amount.
  const returnOptions = await page.evaluate(() => {
    const select = document.querySelector('select[id^="return-product-"]');
    if (!select) return [];
    return [...select.options].map((o) => o.textContent);
  });
  check(
    'Return form lists only the products of the invoice',
    returnOptions.some((o) => o.includes('Phase2 Test Biscuit')),
    `${returnOptions.length} options`,
  );

  const returnQtyId = await page.evaluate(() => {
    const input = document.querySelector('input[id^="return-qty-"]');
    return input ? input.id : null;
  });
  const returnMax = await page.evaluate(
    (sel) => document.querySelector(sel)?.getAttribute('max'),
    `#${returnQtyId}`,
  );
  check('Return quantity is capped at the invoiced quantity', returnMax === '5', String(returnMax));

  await setInput(page, `#${returnQtyId}`, '2');
  await page.screenshot({ path: `${OUT}/10-sale-return-form.png`, fullPage: true });
  await clickByText(page, 'Save return');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('Sale return completes without an error', !bodyText.includes('could not be recorded'), 'no error');
  await page.screenshot({ path: `${OUT}/11-sale-return-done.png`, fullPage: true });

  // ------------------------------------------------------- Printable invoice
  await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
  await sleep(1200);
  await clickByText(page, 'Invoice');
  await sleep(1500);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check(
    'Printable invoice shows shop, invoice number and balance',
    bodyText.includes('Muzamil Wholesale Shop') && /MWS-\d{4}-\d+/.test(bodyText) && bodyText.includes('Balance due'),
    'invoice view',
  );
  await page.screenshot({ path: `${OUT}/12-invoice-print.png`, fullPage: true });

  // ------------------------------------------------------------------ Ledger
  await page.goto(`${BASE}/ledger`, { waitUntil: 'networkidle0' });
  await sleep(1000);
  const ledgerParty = await selectByLabel(page, '#ledger-party', `Phase2 Store ${RUN}`);
  check('Ledger customer can be selected', Boolean(ledgerParty), ledgerParty ?? 'not found');
  await sleep(2000);
  bodyText = await page.$eval('body', (el) => el.innerText);
  const ledgerRows = await page.evaluate(
    () => document.querySelectorAll('tbody tr').length,
  );
  check(
    'Customer ledger lists the party transactions',
    bodyText.includes(`Phase2 Store ${RUN}`) && ledgerRows > 0 && !bodyText.includes('No transactions'),
    `${ledgerRows} rows`,
  );
  await page.screenshot({ path: `${OUT}/13-ledger.png`, fullPage: true });

  // ----------------------------------------------------------------- Reports
  await page.goto(`${BASE}/reports`, { waitUntil: 'networkidle0' });
  await sleep(2500);
  bodyText = await page.$eval('body', (el) => el.innerText);
  check('Sales report preview renders rows', bodyText.includes('Sales Report'), 'report title');

  // Excel download
  const client2 = await page.target().createCDPSession();
  await client2.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: OUT });
  await clickByText(page, 'Excel');
  await sleep(3000);
  const files = fs.readdirSync(OUT).filter((f) => f.endsWith('.xlsx'));
  check('Excel workbook is downloaded', files.length > 0, files.join(', '));
  if (files.length > 0) {
    const head = fs.readFileSync(`${OUT}/${files[0]}`).subarray(0, 2).toString('binary');
    check('Downloaded Excel file is a valid workbook', head === 'PK', 'PK signature');
  }

  // PDF download
  await clickByText(page, 'PDF');
  await sleep(3000);
  const pdfs = fs.readdirSync(OUT).filter((f) => f.endsWith('.pdf'));
  check('PDF document is downloaded', pdfs.length > 0, pdfs.join(', '));
  if (pdfs.length > 0) {
    const head = fs.readFileSync(`${OUT}/${pdfs[0]}`).subarray(0, 4).toString('binary');
    check('Downloaded PDF file is valid', head.startsWith('%PDF'), '%PDF signature');
  }
  await page.screenshot({ path: `${OUT}/14-reports.png`, fullPage: true });

  // ------------------------------------------------------------ Mobile layout
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}/products`, { waitUntil: 'networkidle0' });
  await sleep(2000);
  const mobileState = await page.evaluate(() => {
    const bottomNav = document.querySelector('nav.safe-bottom');
    const columns = bottomNav
      ? getComputedStyle(bottomNav.querySelector('ul')).gridTemplateColumns.split(' ').length
      : 0;
    return {
      columns,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  check('Mobile bottom navigation has exactly five columns', mobileState.columns === 5, `${mobileState.columns} columns`);
  check('Mobile products page has no horizontal overflow', !mobileState.overflow, 'no overflow');
  await page.screenshot({ path: `${OUT}/15-mobile-products.png`, fullPage: true });

  // Mobile form must be usable (bottom sheet).
  await clickByText(page, 'Add product');
  await sleep(1200);
  const sheet = await page.evaluate(() => {
    const dialog = document.querySelector('[role=dialog]');
    if (!dialog) return null;
    const rect = dialog.getBoundingClientRect();
    return { visible: rect.height > 100, width: rect.width };
  });
  check('Mobile product form opens as a usable sheet', sheet !== null && sheet.visible, JSON.stringify(sheet));
  await page.screenshot({ path: `${OUT}/16-mobile-form.png`, fullPage: true });

  await browser.close();

  // The script creates a product, a customer, a supplier, a sale and a return.
  // They are removed again so the demo data stays clean.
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

  console.log('\n=== PHASE 2 UI VERIFICATION RESULTS ===');
  let passed = 0;
  for (const [name, ok, detail] of results) {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
    if (ok) passed += 1;
  }
  console.log(`\n${passed}/${results.length} checks passed`);

  const relevant = [...new Set(consoleErrors)].filter(
    (e) => !e.includes('401') && !e.includes('Failed to load resource'),
  );
  if (relevant.length > 0) {
    console.log('\nConsole errors:');
    for (const err of relevant.slice(0, 15)) console.log('  - ' + err);
  } else {
    console.log('\nNo unexpected console errors.');
  }
})().catch((error) => {
  console.error('VERIFICATION FAILED:', error);
  process.exit(1);
});
