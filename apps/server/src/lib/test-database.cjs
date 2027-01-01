/**
 * The guard that keeps the tests away from the database of the shop.
 *
 * The tests wipe their tables, so they must never be pointed at the database
 * the shop uses. Two things are checked:
 *
 *  - **The URL.** The name of the database in the connection string has to
 *    end with `_test`. A URL that points at `wholesale_manager` is refused.
 *  - **The connection.** Before the first write the name of the database the
 *    client is really connected to is asked from PostgreSQL. A server that
 *    answers with another name is refused too.
 *
 * The file is CommonJS on purpose: the TypeScript of the server, the Node
 * scripts of the tests and the browser verification scripts all read it.
 */

/** The name every test database has to end with. */
const TEST_DATABASE_SUFFIX = '_test';

/**
 * The prefix of the temporary databases the backup engine creates.
 *
 * The backup engine restores a backup into a fresh database to prove that the
 * file can be read back. These databases are created and removed by the
 * engine itself and they are never the database of the shop, so they are
 * allowed next to the test databases.
 */
const TEMPORARY_DATABASE_PREFIX = 'wm_backup_check_';

/**
 * The name of the database in a connection string.
 *
 * `postgresql://user:secret@localhost:5432/wholesale_manager?schema=public`
 * gives `wholesale_manager`.
 *
 * @param {string} url
 * @returns {string}
 */
function databaseNameFromUrl(url) {
  const withoutQuery = url.split('?')[0] || '';
  const withoutTrailingSlash = withoutQuery.replace(/\/+$/, '');
  const lastSlash = withoutTrailingSlash.lastIndexOf('/');
  if (lastSlash === -1) return '';
  return withoutTrailingSlash.slice(lastSlash + 1);
}

/**
 * True when the name of the database is a test database.
 *
 * @param {string} name
 * @returns {boolean}
 */
function isTestDatabaseName(name) {
  return String(name).trim().toLowerCase().endsWith(TEST_DATABASE_SUFFIX);
}

/**
 * True when the connection string points at a test database.
 *
 * @param {string} url
 * @returns {boolean}
 */
function isTestDatabaseUrl(url) {
  return isTestDatabaseName(databaseNameFromUrl(url));
}

/**
 * The same connection string, but pointing at the test database.
 *
 * The host, the port, the user and the password are kept; only the name of
 * the database is changed, so the tests talk to the same server with the same
 * rights, just in another database. A name that already ends with `_test` is
 * left alone.
 *
 * @param {string} url
 * @returns {string}
 */
function resolveTestDatabaseUrl(url) {
  const withoutQuery = url.split('?')[0] || '';
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
  const withoutTrailingSlash = withoutQuery.replace(/\/+$/, '');
  const lastSlash = withoutTrailingSlash.lastIndexOf('/');
  if (lastSlash === -1) return url;

  const name = withoutTrailingSlash.slice(lastSlash + 1);
  const testName = isTestDatabaseName(name) ? name : `${name}${TEST_DATABASE_SUFFIX}`;
  return `${withoutTrailingSlash.slice(0, lastSlash + 1)}${testName}${query}`;
}

/**
 * True when the name is one of the temporary databases of the backup engine.
 *
 * @param {string} name
 * @returns {boolean}
 */
function isTemporaryDatabaseName(name) {
  return String(name).trim().toLowerCase().startsWith(TEMPORARY_DATABASE_PREFIX);
}

/**
 * Refuses a connection string that does not point at a test database.
 *
 * @param {string} url
 * @returns {void}
 */
function assertTestDatabaseUrl(url) {
  const name = databaseNameFromUrl(url);
  if (isTestDatabaseName(name)) return;

  throw new Error(
    `Refusing to touch the database "${name || '(unknown)'}": ` +
      `the tests and the scripts of the tests only run against a database whose name ends with "${TEST_DATABASE_SUFFIX}".`,
  );
}

/**
 * Refuses a connection string that is neither a test database nor one of the
 * temporary databases of the backup engine.
 *
 * The temporary databases are created by the backup engine itself and are
 * removed again right away, so they are safe to write to.
 *
 * @param {string} url
 * @returns {void}
 */
function assertSafeDatabaseUrl(url) {
  const name = databaseNameFromUrl(url);
  if (isTestDatabaseName(name) || isTemporaryDatabaseName(name)) return;

  throw new Error(
    `Refusing to touch the database "${name || '(unknown)'}": ` +
      `the tests and the scripts of the tests only run against a database whose name ends with "${TEST_DATABASE_SUFFIX}".`,
  );
}

/**
 * The name of the database the client is really connected to.
 *
 * @param {{ $queryRawUnsafe: (query: string) => Promise<unknown> }} client
 * @returns {Promise<string>}
 */
async function connectedDatabaseName(client) {
  const rows = await client.$queryRawUnsafe('SELECT current_database() AS name');
  const first = Array.isArray(rows) ? rows[0] : undefined;
  const name = first && typeof first === 'object' ? first.name : undefined;
  return typeof name === 'string' ? name : '';
}

/**
 * Refuses to write when the client is not connected to a test database.
 *
 * @param {{ $queryRawUnsafe: (query: string) => Promise<unknown> }} client
 * @returns {Promise<string>}
 */
async function assertConnectedTestDatabase(client) {
  const name = await connectedDatabaseName(client);
  if (isTestDatabaseName(name)) return name;

  throw new Error(
    `Refusing to write to the database "${name || '(unknown)'}": ` +
      `the tests only run against a database whose name ends with "${TEST_DATABASE_SUFFIX}".`,
  );
}

module.exports = {
  TEST_DATABASE_SUFFIX,
  TEMPORARY_DATABASE_PREFIX,
  databaseNameFromUrl,
  isTestDatabaseName,
  isTestDatabaseUrl,
  isTemporaryDatabaseName,
  resolveTestDatabaseUrl,
  assertTestDatabaseUrl,
  assertSafeDatabaseUrl,
  connectedDatabaseName,
  assertConnectedTestDatabase,
};
