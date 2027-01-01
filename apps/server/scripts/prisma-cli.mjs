#!/usr/bin/env node
/**
 * Runs the Prisma CLI with the environment of the repository.
 *
 * The Prisma CLI reads the `.env` next to the schema, and the schema lives in
 * `apps/server/prisma`, while the environment of the project lives in the
 * `.env` of the repository root. Without this script every `prisma` command
 * fails with "Environment variable not found: DATABASE_URL".
 *
 * The script reads the `.env` of the repository root and the `.env` of the
 * server. A `DATABASE_URL` that is already in the environment is kept, so the
 * tests and the verification scripts can point the CLI at the test database
 * without the `.env` of the shop taking it away again. In test mode the CLI
 * refuses a URL that does not point at a database whose name ends with
 * `_test`.
 *
 * Usage:
 *   node scripts/prisma-cli.mjs migrate deploy
 *   node scripts/prisma-cli.mjs migrate dev
 *   node scripts/prisma-cli.mjs migrate status
 *   node scripts/prisma-cli.mjs generate
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import testDatabase from '../src/lib/test-database.cjs';
import environmentFiles from '../src/config/environment-files.cjs';

const { assertSafeDatabaseUrl } = testDatabase;
const { loadEnvironmentFiles } = environmentFiles;

const serverRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(serverRoot));
const schemaPath = join(serverRoot, 'prisma', 'schema.prisma');

if (!existsSync(schemaPath)) {
  console.error(`[prisma] schema not found at ${schemaPath}`);
  process.exit(1);
}

// A `DATABASE_URL` that is given explicitly always wins over the `.env`
// files. That is what keeps the tests away from the database of the shop,
// because the test bootstrap puts the URL of the test database into the
// environment. It also keeps the backup engine safe: the temporary database
// it restores into gets its own URL, and the `.env` of the shop must not
// point the migrations at the shop database.
//
// The mode is read from the environment and from the `.env` files, so a
// project that sets `NODE_ENV=test` in its `.env` is protected as well.
const { readEnvFile } = environmentFiles;
const fileNodeEnv =
  readEnvFile(join(serverRoot, '.env')).NODE_ENV ?? readEnvFile(join(repoRoot, '.env')).NODE_ENV;
const isTestMode = process.env.NODE_ENV === 'test' || fileNodeEnv === 'test';

loadEnvironmentFiles({
  repoRoot,
  serverRoot,
  protect: isTestMode ? ['DATABASE_URL', 'NODE_ENV'] : ['DATABASE_URL'],
});

// In test mode the CLI may only touch a test database. The temporary
// databases of the backup engine are allowed too: they are created and
// removed by the engine itself.
if (isTestMode) {
  try {
    assertSafeDatabaseUrl(process.env.DATABASE_URL ?? '');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if (!process.env.DATABASE_URL) {
  console.error('');
  console.error('[prisma] DATABASE_URL is not set.');
  console.error(`[prisma] Copy .env.example to ${join(repoRoot, '.env')} and set DATABASE_URL there.`);
  console.error('');
  process.exit(1);
}

/**
 * Finds the Prisma CLI.
 *
 * The entry point of the CLI is started with Node, because the `.bin` shims of
 * Bun do not run on Windows the way the npm ones do.
 */
function resolvePrismaCommand() {
  const candidates = [
    join(repoRoot, 'node_modules', 'prisma', 'build', 'index.js'),
    join(serverRoot, 'node_modules', 'prisma', 'build', 'index.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const node = findNode();
      return node
        ? { command: node, args: [candidate] }
        : { command: process.execPath, args: [candidate] };
    }
  }
  return { command: process.platform === 'win32' ? 'bunx.cmd' : 'bunx', args: ['prisma'] };
}

/** The Node executable, if there is one on the machine. */
function findNode() {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(finder, ['node'], { encoding: 'utf8', shell: true });
  if (result.status !== 0) return null;
  const found = (result.stdout ?? '').split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return found ?? null;
}

const { command, args } = resolvePrismaCommand();
const result = spawnSync(command, [...args, ...process.argv.slice(2), '--schema', schemaPath], {
  cwd: serverRoot,
  stdio: 'inherit',
  shell: false,
  env: process.env,
});

process.exit(result.status ?? 1);
