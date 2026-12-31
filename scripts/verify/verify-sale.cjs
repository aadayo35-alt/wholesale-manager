/**
 * End-to-end check of the sale flow in a real browser.
 *
 * Records a sale through the UI and makes sure the invoice is saved without
 * the "Cannot read properties of undefined (reading 'create')" banner.
 */
const { BASE, startSignedIn } = require('./helpers.cjs');

(async () => {
  const { browser, page } = await startSignedIn();
  const problems = [];

  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });

  try {
    await page.goto(`${BASE}/sales`, { waitUntil: 'networkidle0', timeout: 60000 });

    // Open the "New sale" modal.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((candidate) =>
        /new sale/i.test(candidate.textContent ?? ''),
      );
      if (!button) throw new Error('the "New sale" button was not found');
      button.click();
    });
    await page.waitForSelector('#sale-customer', { timeout: 30000 });

    // The line ids carry a counter, so the first one is looked up by prefix.
    const productButtonId = await page.evaluate(() => {
      const button = document.querySelector('button[id^="sale-product-"]');
      return button ? button.id : null;
    });
    if (!productButtonId) throw new Error('the product picker was not found');

    await page.click(`#${productButtonId}`);
    await page.waitForFunction(
      () => {
        const dropdown = document.querySelector('div.absolute.z-20');
        return dropdown && dropdown.querySelectorAll('ul li button').length > 0;
      },
      { timeout: 30000 },
    );
    await page.evaluate(() => {
      const dropdown = document.querySelector('div.absolute.z-20');
      const option = dropdown?.querySelector('ul li button');
      if (!option) throw new Error('the product list was empty');
      option.click();
    });

    await page.waitForFunction(
      () => {
        const input = document.querySelector('input[id^="price-"]');
        return input && Number(input.value) > 0;
      },
      { timeout: 30000 },
    );

    // Pay part of the invoice so a payment row is created too.
    await page.click('#sale-paid', { clickCount: 3 });
    await page.type('#sale-paid', '10');

    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find(
        (candidate) => /save sale/i.test(candidate.textContent ?? ''),
      );
      if (!button) throw new Error('the "Save sale" button was not found');
      button.click();
    });

    await page.waitForFunction(
      () => {
        const banner = document.querySelector('[role=alert]');
        return !banner || banner.textContent.trim() === '';
      },
      { timeout: 30000 },
    );

    const bannerText = await page.evaluate(() => {
      const banner = document.querySelector('[role=alert]');
      return banner ? banner.textContent.trim() : '';
    });

    if (bannerText) problems.push(`error banner: ${bannerText}`);

    await page.waitForFunction(
      () => document.body.textContent.includes('MWS-') || document.body.textContent.includes('INV-'),
      { timeout: 30000 },
    );

    console.log('sale saved without an error banner');
  } finally {
    await browser.close();
  }

  if (problems.length > 0) {
    console.error('problems:\n' + problems.join('\n'));
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
