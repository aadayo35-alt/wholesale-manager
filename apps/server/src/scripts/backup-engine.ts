/**
 * The backup engine.
 *
 * One run of the engine does four things:
 *
 *  1. it writes a new backup of the shop database,
 *  2. it proves that the backup can really be restored,
 *  3. it copies the backup to the mirror folder and checks the copy,
 *  4. it removes the old backups of the engine, but only when there are
 *     enough good ones left.
 *
 * A backup that cannot be restored is never thrown away. It is set aside with
 * the suffix ".invalid", so the shop can still look at it, and the reason is
 * written to the log.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { BACKUP_PREFIX, isEngineBackup, planPrune, quarantinedName } from './backup-policy.js';
import { writeDump } from './backup-dump.js';
import { checksumOf, restoreAndCompare } from './backup-restore-test.js';

/** The file that says what is known about the backups of the engine. */
export const MANIFEST_NAME = 'wm-backup-manifest.json';

export interface ManifestEntry {
  name: string;
  createdAt: string;
  /** Whether the backup could be restored. */
  valid: boolean;
  /** The checksum of the file, used to compare it with the mirror copy. */
  checksum?: string;
  /** Why the backup is not usable, when it is not. */
  reason?: string;
}

export interface Manifest {
  entries: ManifestEntry[];
}

export interface EngineOptions {
  /** The folder the backups are written to. */
  backupDir: string;
  /** The folder the backups are copied to. May be empty. */
  mirrorDir?: string;
  /** The connection string of the shop database. */
  databaseUrl: string;
  /** The folder with the Prisma migrations. */
  serverRoot: string;
  /** How many days of backups are kept. */
  keepDays?: number;
  /** The number of valid backups that are kept at the very least. */
  minKeep?: number;
  /** When the run started. */
  now?: Date;
  /** Prints a line. */
  log?: (message: string) => void;
}

export interface EngineResult {
  /** The backup that was made. */
  file?: string;
  /** Whether the backup could be restored. */
  valid?: boolean;
  /** What went wrong, when something went wrong. */
  error?: string;
  /** The file the backup was copied to. */
  mirroredTo?: string;
  /** The files that were removed. */
  pruned: string[];
  /** The files that were set aside because they could not be restored. */
  quarantined: string[];
}

/** Reads the manifest of the backup folder. */
export function readManifest(backupDir: string): Manifest {
  const file = path.join(backupDir, MANIFEST_NAME);
  if (!existsSync(file)) return { entries: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Manifest;
    return { entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
  } catch {
    return { entries: [] };
  }
}

/** Writes the manifest of the backup folder. */
export function writeManifest(backupDir: string, manifest: Manifest): void {
  const file = path.join(backupDir, MANIFEST_NAME);
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/** The name a new backup gets. */
export function backupName(now: Date): string {
  return `${BACKUP_PREFIX}${now.toISOString().replace(/[:.]/g, '-')}.sql`;
}

/**
 * Copies the backup to the mirror folder and checks the copy.
 *
 * The copy is compared with the original by checksum. When the mirror cannot
 * be used, the local backup is kept and the reason is returned.
 */
export function mirrorBackup(options: {
  file: string;
  mirrorDir?: string;
}): { mirroredTo?: string; warning?: string } {
  const { file, mirrorDir } = options;
  if (!mirrorDir) return {};

  try {
    if (!existsSync(mirrorDir)) {
      mkdirSync(mirrorDir, { recursive: true });
    }
    const target = path.join(mirrorDir, path.basename(file));
    copyFileSync(file, target);

    const original = checksumOf(file);
    const copy = checksumOf(target);
    if (original !== copy) {
      return {
        warning: `The copy in the mirror folder (${target}) is not the same as the backup. The local backup was kept.`,
      };
    }
    return { mirroredTo: target };
  } catch (error) {
    return {
      warning: `The backup could not be copied to the mirror folder (${mirrorDir}): ${(error as Error).message}. The local backup was kept.`,
    };
  }
}

/**
 * Removes the old backups of the engine.
 *
 * Only the files the engine made itself are considered. The backups that were
 * there before are never touched, and nothing is removed when the newest
 * backup could not be restored.
 */
export function pruneBackups(options: {
  backupDir: string;
  manifest: Manifest;
  now: Date;
  keepDays?: number;
  minKeep?: number;
  log?: (message: string) => void;
}): string[] {
  const { backupDir, manifest, now } = options;
  const log = options.log ?? (() => {});

  const files = manifest.entries
    .map((entry) => ({
      name: entry.name,
      createdAt: new Date(entry.createdAt),
      valid: entry.valid,
    }))
    .filter((file) => isEngineBackup(file.name));

  const plan = planPrune(files, {
    now,
    keepDays: options.keepDays,
    minKeep: options.minKeep,
  });

  if (plan.note) log(plan.note);

  const removed: string[] = [];
  for (const name of plan.prune) {
    const file = path.join(backupDir, name);
    if (!existsSync(file)) continue;
    try {
      // Only the backups of the engine are ever removed, and the plan never
      // contains a backup that could not be restored.
      rmSync(file, { force: true });
      removed.push(name);
      log(`Removed the old backup ${name}`);
    } catch (error) {
      log(`The old backup ${name} could not be removed: ${(error as Error).message}`);
    }
  }
  return removed;
}

/**
 * Runs the backup engine once.
 *
 * The backup is written first and checked afterwards. A backup that cannot be
 * restored is set aside, never deleted, and the run says so.
 */
export async function runBackupEngine(options: EngineOptions): Promise<EngineResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? ((message: string) => console.log(`[backup] ${message}`));

  mkdirSync(options.backupDir, { recursive: true });

  const file = path.join(options.backupDir, backupName(now));
  const prisma = new PrismaClient({ datasources: { db: { url: options.databaseUrl } } });

  let rows = 0;
  try {
    const dump = await writeDump(prisma, file);
    rows = dump.rows;
    log(`The backup was written to ${file} (${dump.rows} rows from ${dump.tables} tables)`);
  } catch (error) {
    await prisma.$disconnect();
    return { pruned: [], quarantined: [], error: (error as Error).message };
  }

  const counts = await prisma
    .$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
          AND table_name <> '_prisma_migrations'
        ORDER BY table_name`,
    )
    .then(async (tables) => {
      const result: Record<string, number> = {};
      for (const { table_name: table } of tables) {
        const counted = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
          `SELECT COUNT(*)::bigint AS count FROM "${table}"`,
        );
        result[table] = Number(counted[0]?.count ?? 0);
      }
      return result;
    })
    .catch(() => ({}) as Record<string, number>);
  await prisma.$disconnect();

  const check = await restoreAndCompare({
    file,
    databaseUrl: options.databaseUrl,
    serverRoot: options.serverRoot,
    expected: counts,
  });

  const manifest = readManifest(options.backupDir);
  manifest.entries = manifest.entries.filter((entry) => entry.name !== path.basename(file));

  if (!check.ok) {
    const setAside = path.join(options.backupDir, quarantinedName(path.basename(file)));
    try {
      renameSync(file, setAside);
    } catch {
      // The file stays where it is when it cannot be moved.
    }
    manifest.entries.push({
      name: quarantinedName(path.basename(file)),
      createdAt: now.toISOString(),
      valid: false,
      reason: check.error,
    });
    writeManifest(options.backupDir, manifest);
    log(`The backup could not be restored and was set aside: ${check.error}`);
    return {
      file: setAside,
      valid: false,
      error: check.error,
      pruned: [],
      quarantined: [path.basename(file)],
    };
  }

  const checksum = checksumOf(file);
  manifest.entries.push({
    name: path.basename(file),
    createdAt: now.toISOString(),
    valid: true,
    checksum,
  });
  writeManifest(options.backupDir, manifest);
  log(`The backup was restored into a temporary database and ${rows} rows were found`);

  const mirror = mirrorBackup({ file, mirrorDir: options.mirrorDir });
  if (mirror.warning) log(mirror.warning);
  else if (mirror.mirroredTo) log(`The backup was copied to ${mirror.mirroredTo}`);

  const pruned = pruneBackups({
    backupDir: options.backupDir,
    manifest,
    now,
    keepDays: options.keepDays,
    minKeep: options.minKeep,
    log,
  });

  writeManifest(options.backupDir, manifest);

  return {
    file,
    valid: true,
    mirroredTo: mirror.mirroredTo,
    pruned,
    quarantined: [],
  };
}

/** The size of a file, in bytes. */
export function fileSize(file: string): number {
  return statSync(file).size;
}
