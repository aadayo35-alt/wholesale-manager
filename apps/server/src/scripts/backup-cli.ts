/**
 * The command line of the backup engine.
 *
 * Usage:
 *   bun run --cwd apps/server db:backup            # make a backup
 *   bun run --cwd apps/server db:backup --dry-run  # only show what would happen
 *
 * The folder of the backups and the mirror folder are read from the
 * environment:
 *
 *   WM_BACKUP_DIR        the folder the backups are written to
 *   WM_BACKUP_MIRROR_DIR the folder the backups are copied to (may be empty)
 *   WM_BACKUP_KEEP_DAYS  how many days of backups are kept (default 14)
 *   WM_BACKUP_MIN_KEEP   the least number of valid backups that are kept (default 14)
 */
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { config as loadEnv } from 'dotenv';
import { runBackupEngine } from './backup-engine.js';

function findRepoRoot(start: string): string {
  let current = start;
  for (let depth = 0; depth < 6; depth += 1) {
    const marker = path.join(current, 'package.json');
    try {
      const content = readFileSync(marker, 'utf8');
      if (JSON.parse(content).name === 'wholesale-manager') return current;
    } catch {
      // Keep looking upwards.
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return start;
}

const repoRoot = findRepoRoot(process.cwd());
const serverRoot = path.join(repoRoot, 'apps', 'server');

loadEnv({ path: path.join(repoRoot, '.env') });
loadEnv({ path: path.join(serverRoot, '.env'), override: true });

const backupDir = process.env.WM_BACKUP_DIR
  ? path.resolve(process.env.WM_BACKUP_DIR)
  : path.join(repoRoot, 'backups');
const mirrorDir = process.env.WM_BACKUP_MIRROR_DIR
  ? path.resolve(process.env.WM_BACKUP_MIRROR_DIR)
  : undefined;
const keepDays = process.env.WM_BACKUP_KEEP_DAYS
  ? Number.parseInt(process.env.WM_BACKUP_KEEP_DAYS, 10)
  : undefined;
const minKeep = process.env.WM_BACKUP_MIN_KEEP
  ? Number.parseInt(process.env.WM_BACKUP_MIN_KEEP, 10)
  : undefined;

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('[backup] DATABASE_URL is not set.');
    process.exitCode = 1;
    return;
  }

  const result = await runBackupEngine({
    backupDir,
    mirrorDir,
    databaseUrl: process.env.DATABASE_URL,
    serverRoot,
    keepDays,
    minKeep,
  });

  if (result.error) {
    console.error(`[backup] The backup failed: ${result.error}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `[backup] Done. Backup: ${result.file ?? 'none'}. Removed old backups: ${result.pruned.length}.`,
  );
}

void main();
