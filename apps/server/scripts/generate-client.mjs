#!/usr/bin/env node
/**
 * Generates the Prisma client in a way that survives Windows.
 *
 * On Windows the query engine file stays locked while a server process is
 * running, so `prisma generate` fails with EPERM. The script reports the
 * problem in plain words instead of a raw file error.
 *
 * Usage:
 *   node scripts/generate-client.mjs           # warn and continue on failure
 *   node scripts/generate-client.mjs --strict  # fail the process on failure
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(serverRoot));
const schemaPath = join(serverRoot, 'prisma', 'schema.prisma');
const strict = process.argv.includes('--strict');

if (!existsSync(schemaPath)) {
  console.error(`[prisma] schema not found at ${schemaPath}`);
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
    if (existsSync(candidate)) return { command: process.execPath, args: [candidate] };
  }
  return { command: process.platform === 'win32' ? 'bunx.cmd' : 'bunx', args: ['prisma'] };
}

const { command, args } = resolvePrismaCommand();
const result = spawnSync(command, [...args, 'generate', '--schema', schemaPath], {
  cwd: serverRoot,
  stdio: 'inherit',
  shell: false,
});

if (result.status === 0) {
  process.exit(0);
}

console.error('');
console.error('[prisma] The Prisma Client could not be regenerated.');
if (process.platform === 'win32') {
  console.error(
    '[prisma] This is usually because a running server still holds the query engine file.\n' +
      '[prisma] Close every running dev server (Ctrl+C in its terminal), then run:\n' +
      '[prisma]   bunx prisma generate\n' +
      '[prisma] and start the server again.',
  );
} else {
  console.error('[prisma] Run "bunx prisma generate" manually and start the server again.');
}
console.error('');

process.exit(strict ? 1 : 0);
