/**
 * Shared setup for the browser verification scripts.
 *
 * The scripts drive a real Chrome against a running server. The server is
 * always the isolated one that `run-isolated.mjs` starts, so the checks never
 * write into the database of the shop. Two values can be overridden from the
 * environment:
 *
 *  - APP_URL     the address of the isolated web app
 *                (default http://localhost:4100)
 *  - CHROME_PATH the Chrome binary to drive
 *
 * Before anything else the script asks the server which database it is
 * connected to. When that is not the verification database, the script stops
 * without writing a single row.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const puppeteer = require('puppeteer-core');
const { assertIsolatedDatabase } = require('./isolation.cjs');

const BASE = process.env.APP_URL || 'http://localhost:4100';

// The guard runs before anything else, so a check can never write its test
// data into the database of the shop.
assertIsolatedDatabase(BASE);

/** The account that the verification scripts sign in with. */
const CREDENTIALS = {
  email: process.env.SEED_ADMIN_EMAIL || 'admin@muzamilwholesale.local',
  password: process.env.SEED_ADMIN_PASSWORD || 'ChangeMe123!',
};

/** Finds the Chrome binary that puppeteer downloaded into the cache. */
function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const cacheRoot = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
  if (!fs.existsSync(cacheRoot)) {
    throw new Error(
      'Chrome was not found. Set CHROME_PATH to a Chrome binary, or install one with "npx puppeteer browsers install chrome".',
    );
  }

  const candidates = [];
  for (const entry of fs.readdirSync(cacheRoot)) {
    candidates.push(path.join(cacheRoot, entry, 'chrome-linux64', 'chrome'));
    candidates.push(path.join(cacheRoot, entry, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'));
    candidates.push(path.join(cacheRoot, entry, 'chrome-win64', 'chrome.exe'));
  }

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(`No Chrome binary was found under ${cacheRoot}. Set CHROME_PATH to point at one.`);
  }
  return found;
}

/** Opens a browser and signs in with the seeded owner account. */
async function startSignedIn() {
  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForSelector('#email', { timeout: 30000 });
  await page.type('#email', CREDENTIALS.email);
  await page.type('#password', CREDENTIALS.password);
  await page.click('button[type=submit]');
  await page.waitForFunction(() => location.pathname === '/', { timeout: 60000 });

  return { browser, page };
}

module.exports = { puppeteer, BASE, CREDENTIALS, findChrome, startSignedIn };
