#!/usr/bin/env node
/**
 * Runs a command of an installed package in a way that also works on Windows.
 *
 * The `scripts` of the workspace packages call `tsc`, `tsx` and `vite` by
 * name. On Unix that works through the shims in `node_modules/.bin`, but on
 * Windows the shims of Bun do not run the way the npm ones do, and the run
 * fails with "bun: unknown error" without saying why.
 *
 * This script starts the entry point of the package itself. Node is used when
 * the machine has it, otherwise Bun runs the file - both understand the same
 * JavaScript.
 *
 * Usage:
 *   bun scripts/run-tool.mjs typescript lib/tsc.js -p tsconfig.json
 *   bun scripts/run-tool.mjs tsx dist/cli.mjs watch src/index.ts
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(here);

const [packageName, entry, ...rest] = process.argv.slice(2);

if (!packageName || !entry) {
  console.error('[tool] Usage: run-tool.mjs <package> <entry> [arguments...]');
  process.exit(1);
}

/**
 * Finds the folder of a package, looking in the workspace package first and
 * then in the folders above it.
 */
function resolvePackageDir(name) {
  const candidates = [
    join(repoRoot, 'node_modules', name),
    join(repoRoot, 'apps', 'server', 'node_modules', name),
    join(repoRoot, 'apps', 'web', 'node_modules', name),
    join(repoRoot, 'shared', 'constants', 'node_modules', name),
    join(repoRoot, 'shared', 'types', 'node_modules', name),
    join(repoRoot, 'shared', 'validation', 'node_modules', name),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** The Node executable of the machine, if there is one. */
function findNode() {
  if (process.env.WHOLESALE_NODE) return process.env.WHOLESALE_NODE;

  const finder = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(finder, ['node'], { encoding: 'utf8', shell: true });
  if (result.status !== 0) return null;

  const found = (result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .find((line) => !line.includes('node_modules'));

  return found ?? null;
}

const packageDir = resolvePackageDir(packageName);
if (!packageDir) {
  console.error(`[tool] The package "${packageName}" is not installed. Run "bun install" first.`);
  process.exit(1);
}

const entryPath = join(packageDir, entry);
if (!existsSync(entryPath)) {
  console.error(`[tool] The file "${entryPath}" does not exist.`);
  process.exit(1);
}

const node = findNode();
const command = node ?? process.execPath;
const args = [entryPath, ...rest];

const result = spawnSync(command, args, {
  cwd: resolve(process.cwd()),
  stdio: 'inherit',
  shell: false,
  env: process.env,
});

if (result.error) {
  console.error(`[tool] The command could not be started: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
