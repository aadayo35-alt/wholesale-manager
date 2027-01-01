#!/usr/bin/env node
/**
 * Runs the browser verification scripts against an isolated database.
 *
 * The scripts drive a real browser against a real server. When they run
 * against the database of the shop, their test invoices, products and payments
 * stay behind in the real data. This runner therefore:
 *
 *  1. makes sure the `wholesale_manager_test` database exists and has the
 *     current schema,
 *  2. fills it with the fixture data the checks expect,
 *  3. starts a second server on its own port, connected to that database,
 *  4. runs the requested verification scripts against it,
 *  5. stops the server again.
 *
 * The server is started with `EXPOSE_DATABASE_NAME`, so every script can ask
 * it which database it is connected to and refuse to run against the shop
 * database (see scripts/verify/isolation.cjs).
 *
 * Usage:
 *   node scripts/verify/run-isolated.mjs                # all checks
 *   node scripts/verify/run-isolated.mjs verify-ui.cjs  # one check
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const serverRoot = path.join(repoRoot, 'apps', 'server');

// The guard that keeps the verification away from the database of the shop.
const requireFromServer = createRequire(path.join(serverRoot, 'package.json'));
const { assertTestDatabaseUrl, isTestDatabaseName } = requireFromServer(
  path.join(serverRoot, 'src', 'lib', 'test-database.cjs'),
);

const TEST_DATABASE = 'wholesale_manager_test';
const PORT = Number(process.env.VERIFY_PORT ?? 4100);
const BASE_URL = `http://localhost:${PORT}`;

const ALL_SCRIPTS = [
  'verify-ui.cjs',
  'verify-phase1.cjs',
  'verify-phase2.cjs',
  'verify-phase3.cjs',
  'verify-actions.cjs',
  'verify-pagination.cjs',
  'verify-settlement.cjs',
];

/**
 * The environment of the repository, loaded without overwriting.
 *
 * The loader of the server is used, so the `.env` of the root and the `.env`
 * of the server are read the same way as everywhere else. A `DATABASE_URL`
 * that is given explicitly is never replaced by a file.
 */
function loadEnvironment() {
  const { loadEnvironmentFiles } = requireFromServer(
    path.join(serverRoot, 'src', 'config', 'environment-files.cjs'),
  );
  loadEnvironmentFiles({ repoRoot, serverRoot, protect: ['DATABASE_URL'] });
}

/** The connection string of the verification database. */
function testDatabaseUrl() {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL is not set in the environment of the repository.');
  const url = new URL(base);
  url.pathname = `/${TEST_DATABASE}`;

  // The guard refuses a URL that does not point at a test database.
  assertTestDatabaseUrl(url.toString());
  if (!isTestDatabaseName(TEST_DATABASE)) {
    throw new Error(`The verification database "${TEST_DATABASE}" is not a test database.`);
  }
  return url.toString();
}

/** Runs a command and stops the runner when it fails. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    env: { ...process.env, ...options.env },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    console.error(`[verify] "${command} ${args.join(' ')}" failed.`);
    process.exit(result.status ?? 1);
  }
}

/**
 * Creates the verification database when it does not exist yet.
 *
 * The Prisma client cannot create a database on its own, so the connection is
 * made to the maintenance database of the same PostgreSQL server.
 */
async function ensureDatabaseExists(databaseUrl) {
  const { createRequire } = await import('node:module');
  const require = createRequire(path.join(serverRoot, 'package.json'));
  const { PrismaClient } = require('@prisma/client');
  const url = new URL(databaseUrl);
  url.pathname = '/postgres';
  const prisma = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  try {
    const rows = await prisma.$queryRawUnsafe(
      'SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname',
    );
    const names = rows.map((row) => row.datname);
    if (!names.includes(TEST_DATABASE)) {
      await prisma.$executeRawUnsafe(`CREATE DATABASE "${TEST_DATABASE}"`);
      console.log(`[verify] Created the database ${TEST_DATABASE}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

/** Applies the migrations to the verification database. */
function applyMigrations(databaseUrl) {
  console.log('[verify] Applying the migrations to the verification database');
  run(process.execPath, [path.join(serverRoot, 'scripts', 'prisma-cli.mjs'), 'migrate', 'deploy'], {
    cwd: serverRoot,
    env: { DATABASE_URL: databaseUrl, NODE_ENV: 'test' },
  });
}

/** Fills the verification database with the data the checks expect. */
function seedFixtures(databaseUrl) {
  console.log('[verify] Filling the verification database with the fixture data');
  run(process.execPath, [path.join(serverRoot, 'scripts', 'seed-verify-fixtures.mjs')], {
    cwd: serverRoot,
    env: { DATABASE_URL: databaseUrl },
  });
}

/** Starts the isolated server and waits until it answers. */
function startServer(databaseUrl) {
  console.log(`[verify] Starting the isolated server on port ${PORT}`);
  const child = spawn(
    process.execPath,
    [path.join(serverRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'src/index.ts'],
    {
      cwd: serverRoot,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        NODE_ENV: 'test',
        PORT: String(PORT),
        HOST: '127.0.0.1',
        EXPOSE_DATABASE_NAME: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  child.stdout.on('data', (chunk) => process.stdout.write(`[server] ${chunk}`));
  child.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));
  return child;
}

/** Waits for the server to answer and checks which database it uses. */
async function waitForServer(databaseUrl) {
  const health = await fetch(`${BASE_URL}/api/v1/health`).catch(() => null);
  if (!health || !health.ok) return false;

  const payload = await health.json().catch(() => null);
  const name = payload?.checks?.database?.name;
  if (name !== TEST_DATABASE) {
    console.error(
      `[verify] The isolated server is connected to "${name}" instead of "${TEST_DATABASE}". Stopping.`,
    );
    return false;
  }
  return true;
}

/** Runs one verification script against the isolated server. */
function runScript(script, databaseUrl) {
  const file = path.join(here, script);
  if (!existsSync(file)) {
    console.error(`[verify] The script ${script} does not exist.`);
    process.exit(1);
  }

  console.log(`\n[verify] === ${script} ===`);
  const result = spawnSync(process.execPath, [file], {
    cwd: repoRoot,
    env: {
      ...process.env,
      APP_URL: BASE_URL,
      DATABASE_URL: databaseUrl,
      SEED_ADMIN_EMAIL: process.env.SEED_ADMIN_EMAIL,
      SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD,
    },
    stdio: 'inherit',
  });
  return result.status === 0;
}

async function main() {
  loadEnvironment();
  const databaseUrl = testDatabaseUrl();

  await ensureDatabaseExists(databaseUrl);
  applyMigrations(databaseUrl);
  seedFixtures(databaseUrl);

  const requested = process.argv.slice(2);
  const scripts = requested.length > 0 ? requested : ALL_SCRIPTS;

  const server = startServer(databaseUrl);
  let failed = false;

  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (await waitForServer(databaseUrl)) {
        ready = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (!ready) {
      console.error('[verify] The isolated server did not become ready.');
      failed = true;
    } else {
      console.log(`[verify] The isolated server is ready on ${BASE_URL}`);
      for (const script of scripts) {
        if (!runScript(script, databaseUrl)) failed = true;
      }
    }
  } finally {
    server.kill('SIGTERM');
  }

  if (failed) {
    console.error('\n[verify] Some checks failed.');
    process.exitCode = 1;
  } else {
    console.log('\n[verify] All checks passed.');
  }
}

void main();
