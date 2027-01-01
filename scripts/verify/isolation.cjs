/**
 * Isolation guard for the browser verification scripts.
 *
 * The scripts drive a real browser against a running server. When that server
 * is connected to the database of the shop, every check leaves its test rows
 * behind in the real data - and the numbers of the shop are wrong afterwards.
 *
 * The guard therefore asks the server which database it is connected to. The
 * server only answers that question when `EXPOSE_DATABASE_NAME` is on, and
 * the answer has to be the verification database. Anything else stops the
 * script before it writes a single row.
 */
const { execFileSync } = require('child_process');
const path = require('path');

const { isTestDatabaseName } = require(
  path.join(__dirname, '..', '..', 'apps', 'server', 'src', 'lib', 'test-database.cjs'),
);

/** The only database the browser checks are allowed to touch. */
const ALLOWED_DATABASE = 'wholesale_manager_test';

/**
 * Reads the name of the database the server at the given address is using.
 *
 * Returns an empty string when the server cannot be reached or does not
 * report the name.
 */
function databaseNameOf(baseUrl) {
  const script =
    `fetch(${JSON.stringify(`${baseUrl}/api/v1/health`)}).then((r) => r.json()).then((j) => {` +
    `const name = j?.checks?.database?.name ?? '';` +
    `process.stdout.write(String(name));` +
    `}).catch(() => process.stdout.write(''));`;

  try {
    return execFileSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/**
 * Stops the script when the server is not connected to the verification
 * database.
 *
 * @param {string} baseUrl The address of the server the scripts drive.
 */
function assertIsolatedDatabase(baseUrl) {
  const name = databaseNameOf(baseUrl);
  if (name === ALLOWED_DATABASE || isTestDatabaseName(name)) return;

  if (name === '') {
    console.error(
      `[verify] Refusing to run: the server at ${baseUrl} did not report its database.\n` +
        `[verify] The browser checks only run against "${ALLOWED_DATABASE}".\n` +
        `[verify] Start the isolated server with "bun run verify:isolated" instead.`,
    );
  } else {
    console.error(
      `[verify] Refusing to run: the server at ${baseUrl} is connected to "${name}".\n` +
        `[verify] The browser checks would write their test data into the shop database.\n` +
        `[verify] Only "${ALLOWED_DATABASE}" is allowed.`,
    );
  }
  process.exit(1);
}

module.exports = { ALLOWED_DATABASE, assertIsolatedDatabase, databaseNameOf };
