/**
 * Test bootstrap.
 *
 * Loaded with `bun test --preload ./tests/setup.ts` so the environment points
 * at a dedicated test database before any module reads it. The installation
 * database is never touched by the test suite.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');

/**
 * Derives the test database URL from the configured DATABASE_URL by swapping
 * the database name. Falls back to a conventional name so the suite also runs
 * on a machine without a `.env` file.
 */
function buildTestDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL ?? '';
  const match = configured.match(/^(?<prefix>.*\/\/[^/]+\/)(?<database>[^?]*)(?<suffix>\?.*)?$/);

  if (match?.groups) {
    const { prefix, suffix } = match.groups;
    return `${prefix}wholesale_manager_test${suffix ?? '?schema=public'}`;
  }

  return 'postgresql://wholesale@localhost:5432/wholesale_manager_test?schema=public';
}

process.env.DATABASE_URL = buildTestDatabaseUrl();
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.JWT_SECRET =
  process.env.JWT_SECRET ?? 'test-secret-key-that-is-long-enough-for-validation';

// Keep the repository root discoverable for the env loader.
process.env.WHOLESALE_REPO_ROOT = repoRoot;
