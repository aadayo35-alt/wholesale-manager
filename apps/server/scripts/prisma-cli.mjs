#!/usr/bin/env node
/**
 * Runs the Prisma CLI with the environment of the repository.
 *
 * The Prisma CLI reads the `.env` next to the schema, and the schema lives in
 * `apps/server/prisma`, while the environment of the project lives in the
 * `.env` of the repository root. Without this script every `prisma` command
 * fails with "Environment variable not found: DATABASE_URL".
 *
 * The script loads the root `.env`, adds the `DATABASE_URL` that is already in
 * the environment (an explicit value always wins) and then hands the command
 * over to the Prisma CLI.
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

const serverRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(serverRoot));
const schemaPath = join(serverRoot, 'prisma', 'schema.prisma');

if (!existsSync(schemaPath)) {
  console.error(`[prisma] schema not found at ${schemaPath}`);
  process.exit(1);
}

// The environment of the repository root, loaded without overwriting the
// values that are already set.
const { config: loadEnv } = await import('dotenv');
const rootEnv = join(repoRoot, '.env');
if (existsSync(rootEnv)) {
  loadEnv({ path: rootEnv });
}
const serverEnv = join(serverRoot, '.env');
if (existsSync(serverEnv)) {
  loadEnv({ path: serverEnv, override: true });
}

if (!process.env.DATABASE_URL) {
  console.error('');
  console.error('[prisma] DATABASE_URL is not set.');
  console.error(`[prisma] Copy .env.example to ${rootEnv} and set DATABASE_URL there.`);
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
