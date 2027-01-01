#!/usr/bin/env node
/**
 * Applies the migrations to the dedicated test database.
 *
 * The test suite never touches the database of the installation, so the test
 * database gets its own URL: the database name of the configured URL is
 * swapped for the name that ends with `_test`. The URL that is given
 * explicitly always wins over the `.env` files, so the `apps/server/.env` of
 * the shop cannot point the migrations at the shop database.
 *
 * The script refuses to run when the URL does not point at a test database and
 * checks the name of the database it is really connected to afterwards.
 *
 * Usage:
 *   node scripts/test-setup.mjs
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import testDatabase from '../src/lib/test-database.cjs';
import environmentFiles from '../src/config/environment-files.cjs';

const { assertConnectedTestDatabase, assertTestDatabaseUrl, resolveTestDatabaseUrl } = testDatabase;
const { loadEnvironmentFiles } = environmentFiles;

const serverRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(serverRoot));

// The values of the environment win over the `.env` files.
loadEnvironmentFiles({
  repoRoot,
  serverRoot,
  protect: ['DATABASE_URL', 'NODE_ENV'],
});

/** The configured URL with the name of the database swapped for the test one. */
function buildTestDatabaseUrl() {
  const configured = process.env.DATABASE_URL ?? '';
  if (configured) return resolveTestDatabaseUrl(configured);

  return 'postgresql://wholesale@localhost:5432/wholesale_manager_test?schema=public';
}

const testUrl = buildTestDatabaseUrl();

// The guard refuses a URL that does not point at a test database.
assertTestDatabaseUrl(testUrl);

const result = spawnSync(
  process.execPath,
  [join(serverRoot, 'scripts', 'prisma-cli.mjs'), 'migrate', 'deploy'],
  {
    cwd: serverRoot,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testUrl, NODE_ENV: 'test' },
  },
);

if (result.status !== 0) process.exit(result.status ?? 1);

/** The name of the database the migrations really went to. */
async function checkConnectedDatabase() {
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
  try {
    const name = await assertConnectedTestDatabase(prisma);
    console.log(`[test-setup] The migrations were applied to the database "${name}".`);
  } finally {
    await prisma.$disconnect();
  }
}

try {
  await checkConnectedDatabase();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
