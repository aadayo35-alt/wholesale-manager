#!/usr/bin/env node
/**
 * Applies the migrations to the dedicated test database.
 *
 * The test suite never touches the database of the installation, so the test
 * database gets its own URL: the database name of the configured URL is
 * swapped for `wholesale_manager_test`.
 *
 * Usage:
 *   node scripts/test-setup.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(serverRoot));

const { config: loadEnv } = await import('dotenv');
const rootEnv = join(repoRoot, '.env');
if (existsSync(rootEnv)) loadEnv({ path: rootEnv });
const serverEnv = join(serverRoot, '.env');
if (existsSync(serverEnv)) loadEnv({ path: serverEnv, override: true });

/** The configured URL with the name of the database swapped for the test one. */
function buildTestDatabaseUrl() {
  const configured = process.env.DATABASE_URL ?? '';
  const match = configured.match(/^(?<prefix>.*\/\/[^/]+\/)(?<database>[^?]*)(?<suffix>\?.*)?$/);

  if (match?.groups) {
    const { prefix, suffix } = match.groups;
    return `${prefix}wholesale_manager_test${suffix ?? '?schema=public'}`;
  }

  return 'postgresql://wholesale@localhost:5432/wholesale_manager_test?schema=public';
}

const testUrl = buildTestDatabaseUrl();
const result = spawnSync(
  process.execPath,
  [join(serverRoot, 'scripts', 'prisma-cli.mjs'), 'migrate', 'deploy'],
  {
    cwd: serverRoot,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: testUrl },
  },
);

process.exit(result.status ?? 1);
