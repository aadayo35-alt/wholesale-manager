#!/usr/bin/env node
/**
 * Makes a backup of the shop database.
 *
 * The work is done by the backup engine of the server
 * (src/scripts/backup-engine.ts). This file only starts it, so the old
 * command keeps working.
 *
 * Usage:
 *   node scripts/backup-db.mjs
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repoRoot = path.dirname(path.dirname(serverRoot));

const result = spawnSync(
  process.execPath,
  [
    path.join(repoRoot, 'scripts', 'run-tool.mjs'),
    'tsx',
    'dist/cli.mjs',
    'src/scripts/backup-cli.ts',
    ...process.argv.slice(2),
  ],
  { cwd: serverRoot, stdio: 'inherit' },
);

process.exit(result.status ?? 1);
