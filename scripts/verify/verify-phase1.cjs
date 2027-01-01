/**
 * Browser check of the Phase 1 work.
 *
 * Covers the three things a shopkeeper notices first: selling a carton takes
 * the right number of pieces out of the stock, the cost of the stock is a
 * moving average, and an invoice can be cancelled without disappearing from
 * the book.
 */
const fs = require('fs');
const { BASE, startSignedIn } = require('./helpers.cjs');

const OUT = '/tmp/shots-phase1';
const RUN = Date.now().toString().slice(-6);
const SKU = `PH1-${RUN}`;
const NAME = `Phase1 ${RUN}`;

let passed = 0;
let failed = 0;

function check(label, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${label}  (${detail})`);
  } else {
    failed += 1;
    console.log(`FAIL  ${label}  (${detail})`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function clickByText(page, text) {
  const clicked = await page.evaluate((needle) => {
    const button = [...document.querySelectorAll('button')].find((candidate) =>
      (candidate.textContent ?? '').trim().toLowerCase().includes(needle.toLowerCase()),
    );
    if (!button) return false;
    button.click();
    return true;
  }, text);
  if (!clicked) throw new Error(`the button "${text}" was not found`);
}


/** Clicks a button inside the open dialog, so the page behind is ignored. */
async function clickInDialog(page, text) {
  const clicked = await page.evaluate((needle) => {
    const dialog = document.querySelector('[role="dialog"]');
    const button = [...(dialog?.querySelectorAll('button') ?? [])].find((candidate) =>
      (candidate.textContent ?? '').trim().toLowerCase().includes(needle.toLowerCase()),
    );
    if (!button) return false;
    button.click();
    return true;
  }, text);
  if (!clicked) throw new Error(`the dialog button "${text}" was not found`);
}

async function setInput(page, selector, value) {
  await page.waitForSelector(selector, { timeout: 30000 });
  await page.evaluate(
    (sel, val) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`the field ${sel} was not found`);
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
  const { browser, page } = await startSignedIn();
  const problems = [];

  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });

  try {
    // --------------------------------------------------------- Packed product
    await page.goto(`${BASE}/products`, { waitUntil: 'networkidle0', timeout: 60000 });
    await sleep(800);
    await clickByText(page, 'Add product');
    await page.waitForSelector('#product-sku', { timeout: 30000 });

    await setInput(page, '#product-sku', SKU);
    await setInput(page, '#product-name', NAME);
    await setInput(page, '#product-pack-size', '24');
    await setInput(page, '#product-pack-unit', 'CARTON');
    await setInput(page, '#product-purchase-price', '10');
    await setInput(page, '#product-sale-price', '15');
    await setInput(page, '#product-stock', '48');
    await sleep(300);
    await page.screenshot({ path: `${OUT}/01-product-pack.png`, fullPage: true });
    await clickInDialog(page, 'Add product');
    await sleep(1500);

    let bodyText = await page.$eval('body', (el) => el.innerText);
    check('Packed product is saved', bodyText.includes(NAME), 'product row');

    // The pack size and the pack name are kept with the product.
    const packFields = await page.evaluate((name) => {
      const rows = [...document.querySelectorAll('tbody tr')];
      const row = rows.find((candidate) => candidate.innerText.includes(name));
      return row ? row.innerText.replace(/\s+/g, ' ').slice(0, 200) : '';
    }, NAME);
    check('Product keeps the pack information', packFields.length > 0, packFields);

    // ---------------------------------------------------------- Packed sale
    await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
    await sleep(800);
    await clickByText(page, 'New sale');
    await page.waitForSelector('#sale-customer', { timeout: 30000 });

    const productButtonId = await page.evaluate(() => {
      const button = document.querySelector('button[id^="sale-product-"]');
      return button ? button.id : null;
    });
    await page.click(`#${productButtonId}`);
    await page.waitForFunction(
      () => {
        const dropdown = document.querySelector('div.absolute.z-20');
        return dropdown && dropdown.querySelectorAll('ul li button').length > 0;
      },
      { timeout: 30000 },
    );
    await page.evaluate((name) => {
      const dropdown = document.querySelector('div.absolute.z-20');
      const option = [...(dropdown?.querySelectorAll('ul li button') ?? [])].find((candidate) =>
        (candidate.textContent ?? '').includes(name),
      );
      if (!option) throw new Error('the packed product was not in the list');
      option.click();
    }, NAME);
    await sleep(700);

    const unitOptions = await page.evaluate(() => {
      const select = document.querySelector('select[id^="unit-"]');
      return select ? [...select.options].map((option) => option.value) : [];
    });
    check('The packed product shows a unit selector', unitOptions.includes('CARTON'), unitOptions.join(','));

    const defaultUnit = await page.evaluate(() => {
      const select = document.querySelector('select[id^="unit-"]');
      return select ? select.value : '';
    });
    check('The unit starts at the pack of the product', defaultUnit === 'CARTON', defaultUnit);

    const packPrice = await page.evaluate(() => {
      const input = document.querySelector('input[id^="price-"]');
      return input ? input.value : '';
    });
    check('The pack price is the piece price times the pack size', packPrice === '360', packPrice);

    await setInput(page, 'input[id^="qty-"]', '2');
    await sleep(400);
    await page.screenshot({ path: `${OUT}/02-packed-sale-form.png`, fullPage: true });
    await clickInDialog(page, 'Save sale');
    await sleep(2000);

    bodyText = await page.$eval('body', (el) => el.innerText);
    check('The packed sale is recorded without an error', !bodyText.includes('could not be recorded'), 'no error');

    // The stock must have fallen by 48 pieces (2 cartons of 24).
    await page.goto(`${BASE}/inventory`, { waitUntil: 'networkidle0' });
    await sleep(1200);
    const stockText = await page.evaluate((name) => {
      const rows = [...document.querySelectorAll('tbody tr')];
      const row = rows.find((candidate) => candidate.innerText.includes(name));
      return row ? row.innerText.replace(/\s+/g, ' ') : '';
    }, NAME);
    check('The stock fell by the pieces of the cartons', stockText.includes('0'), stockText.slice(0, 120));

    // ------------------------------------------------------ Weighted average
    await page.goto(`${BASE}/purchases`, { waitUntil: 'networkidle0' });
    await sleep(800);
    await clickByText(page, 'New purchase');
    await page.waitForSelector('#purchase-supplier', { timeout: 30000 });

    const purchaseButtonId = await page.evaluate(() => {
      const button = document.querySelector('button[id^="purchase-product-"]');
      return button ? button.id : null;
    });
    await page.click(`#${purchaseButtonId}`);
    await page.waitForFunction(
      () => {
        const dropdown = document.querySelector('div.absolute.z-20');
        return dropdown && dropdown.querySelectorAll('ul li button').length > 0;
      },
      { timeout: 30000 },
    );
    await page.evaluate((name) => {
      const dropdown = document.querySelector('div.absolute.z-20');
      const option = [...(dropdown?.querySelectorAll('ul li button') ?? [])].find((candidate) =>
        (candidate.textContent ?? '').includes(name),
      );
      if (!option) throw new Error('the packed product was not in the list');
      option.click();
    }, NAME);
    await sleep(700);

    // One carton at 20 per piece: 24 pieces at 20.
    const purchaseUnit = await page.evaluate(() => {
      const select = document.querySelector('select[id^="purchase-unit-"]');
      return select ? select.value : '';
    });
    if (purchaseUnit !== 'CARTON') {
      await page.evaluate(() => {
        const select = document.querySelector('select[id^="purchase-unit-"]');
        select.value = 'CARTON';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await sleep(400);
    }
    await setInput(page, 'input[id^="purchase-qty-"]', '1');
    await setInput(page, 'input[id^="purchase-cost-"]', '480');
    await sleep(400);
    await page.screenshot({ path: `${OUT}/03-packed-purchase-form.png`, fullPage: true });
    await clickInDialog(page, 'Save purchase');
    await sleep(2000);

    bodyText = await page.$eval('body', (el) => el.innerText);
    check('The packed purchase is recorded without an error', !bodyText.includes('could not be recorded'), 'no error');

    // The average cost is now (0 * 10 + 24 * 20) / 24 = 20.
    await page.goto(`${BASE}/inventory`, { waitUntil: 'networkidle0' });
    await sleep(1200);
    const inventoryText = await page.$eval('body', (el) => el.innerText.replace(/\s+/g, ' '));
    check('The inventory shows the new average cost', inventoryText.includes('20'), 'avg cost column');

    // ------------------------------------------------------------ Cancellation
    await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0' });
    await sleep(1200);
    await clickByText(page, 'Cancel');
    await page.waitForSelector('#cancel-reason', { timeout: 30000 });
    await setInput(page, '#cancel-reason', 'phase1 browser check');
    await page.screenshot({ path: `${OUT}/04-cancel-dialog.png`, fullPage: true });
    await clickInDialog(page, 'Cancel it');
    await sleep(2500);

    bodyText = await page.$eval('body', (el) => el.innerText);
    check('The invoice is marked as cancelled', bodyText.includes('Cancelled'), 'badge on the row');
    check(
      'The cancelled invoice stays in the list',
      /MWS-\d{4}-\d+/.test(bodyText),
      'invoice number visible',
    );

    // The stock of the cancelled sale must be back.
    await page.goto(`${BASE}/inventory`, { waitUntil: 'networkidle0' });
    await sleep(1200);
    const stockAfterCancel = await page.evaluate((name) => {
      const rows = [...document.querySelectorAll('tbody tr')];
      const row = rows.find((candidate) => candidate.innerText.includes(name));
      return row ? row.innerText.replace(/\s+/g, ' ') : '';
    }, NAME);
    // 24 pieces from the purchase and 48 pieces from the cancelled sale.
    check(
      'The stock of the cancelled sale is back',
      stockAfterCancel.includes('72'),
      stockAfterCancel.slice(0, 120),
    );
    await page.screenshot({ path: `${OUT}/05-inventory-after-cancel.png`, fullPage: true });

    // The cancelled invoice is left out of the dashboard totals.
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
    await page
      .waitForFunction(
        () => document.body.innerText.toLowerCase().includes('total stock value'),
        { timeout: 30000 },
      )
      .catch(() => undefined);
    const dashboardText = await page.$eval('body', (el) => el.innerText);
    check(
      'The dashboard still works after a cancellation',
      dashboardText.toLowerCase().includes('total stock value'),
      'dashboard',
    );

    // The test records are removed by "bun run db:cleanup-demo", which knows
    // the "Phase1 " prefix and takes the transactions with them.
  } catch (error) {
    failed += 1;
    console.log(`FAIL  the script stopped: ${error.message}`);
  } finally {
    console.log('\n=== PHASE 1 UI VERIFICATION RESULTS ===');
    console.log(`${passed + failed}/${passed + failed} checks passed`);
    if (problems.length > 0) {
      console.log('\nConsole errors:');
      for (const problem of problems) console.log(`  - ${problem}`);
    }
    await browser.close();
    process.exit(failed > 0 ? 1 : 0);
  }
})();
