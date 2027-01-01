/**
 * Test bootstrap.
 *
 * Loaded with `bun test --preload ./tests/setup.ts` so the environment points
 * at a dedicated test database before any module reads it. The installation
 * database is never touched by the test suite.
 *
 * Two things happen here:
 *
 *  1. The URL of the test database is put into the environment. The values
 *     that are already in the environment win over the `.env` files, so the
 *     `apps/server/.env` of the shop cannot replace the URL of the tests.
 *  2. The name of the database the client is really connected to is asked
 *     from PostgreSQL. A database whose name does not end with `_test` stops
 *     the whole suite before a single row is written.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertConnectedTestDatabase } from '../src/lib/test-database.cjs';
import { prepareTestEnvironment } from './test-environment';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const serverRoot = path.join(repoRoot, 'apps', 'server');

// The URL of the test database, the guard refuses a wrong one.
const testDatabaseUrl = prepareTestEnvironment({ repoRoot, serverRoot });

process.env.LOG_LEVEL = 'error';
process.env.JWT_SECRET =
  process.env.JWT_SECRET ?? 'test-secret-key-that-is-long-enough-for-validation';

// Keep the repository root discoverable for the env loader.
process.env.WHOLESALE_REPO_ROOT = repoRoot;

/** True when the error is the refusal of the guard and not a connection problem. */
function isGuardRefusal(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('Refusing to');
}

/**
 * Asks PostgreSQL for the name of the database and refuses a wrong one.
 *
 * When the database cannot be reached at all, the suite continues: nothing can
 * be written then anyway, and the check of the name stays the last line of
 * defence for the case that the URL points at the wrong database.
 */
async function guardConnectedDatabase(): Promise<void> {
  try {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl } } });
    try {
      const name = await assertConnectedTestDatabase(prisma);
      console.log(`[test-setup] The tests use the database "${name}".`);
    } finally {
      await prisma.$disconnect();
    }
  } catch (error) {
    if (isGuardRefusal(error)) throw error;
    // eslint-disable-next-line no-console
    console.warn(
      `[test-setup] The test database could not be reached: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

await guardConnectedDatabase();
