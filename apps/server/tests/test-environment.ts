/**
 * The preparation of the test environment.
 *
 * The test bootstrap (`tests/setup.ts`) uses this module, and the proof test
 * uses it as well. Both therefore walk the same way.
 *
 * The steps are:
 *
 *  1. The `.env` files are read, so the host, the user and the password of
 *     the database are known.
 *  2. The name of the database of the configured URL is swapped for the name
 *     of the test database. The URL of the shop never survives this step.
 *  3. The URL of the test database is put into the environment. The values
 *     that are already in the environment are protected, so the
 *     `apps/server/.env` of the shop cannot take the URL away again.
 */
import { loadEnvironmentFiles } from '../src/config/environment-files.cjs';
import {
  assertTestDatabaseUrl,
  resolveTestDatabaseUrl,
} from '../src/lib/test-database.cjs';

export interface TestEnvironmentOptions {
  /** The root of the repository, the folder with the workspace `package.json`. */
  repoRoot: string;
  /** The root of the server, the folder with the `prisma` schema. */
  serverRoot: string;
  /** The environment to fill. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
}

/** The URL that is used when nothing is configured at all. */
const FALLBACK_TEST_DATABASE_URL =
  'postgresql://wholesale@localhost:5432/wholesale_manager_test?schema=public';

/**
 * The URL of the test database.
 *
 * The name of the database of the configured URL is swapped for the name that
 * ends with `_test`. The rest of the connection string stays the same, so the
 * tests talk to the same PostgreSQL server with the same rights.
 */
export function buildTestDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.DATABASE_URL ?? '';
  if (configured) return resolveTestDatabaseUrl(configured);

  return FALLBACK_TEST_DATABASE_URL;
}

/**
 * Fills the environment for the tests and returns the URL of the test
 * database.
 *
 * The guard refuses a URL that does not point at a test database, so a wrong
 * URL stops the whole suite before a single row is written.
 */
export function prepareTestEnvironment(options: TestEnvironmentOptions): string {
  const env = options.env ?? process.env;

  // The `.env` files give the host, the user and the password of the
  // database. A URL that is already in the environment wins over the files.
  loadEnvironmentFiles({
    repoRoot: options.repoRoot,
    serverRoot: options.serverRoot,
    env,
    protect: ['DATABASE_URL', 'NODE_ENV'],
  });

  const testDatabaseUrl = buildTestDatabaseUrl(env);

  // The guard refuses a URL that does not point at a test database.
  assertTestDatabaseUrl(testDatabaseUrl);

  env.DATABASE_URL = testDatabaseUrl;
  env.NODE_ENV = 'test';

  return testDatabaseUrl;
}
