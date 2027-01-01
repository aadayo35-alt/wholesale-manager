/**
 * The rules of the backup folder.
 *
 * The rules live in their own module, away from the database, so they can be
 * tested without a database. The engine asks this module what to keep and
 * what to remove, and the module only ever answers about the files the engine
 * made itself.
 */

/**
 * The name every backup of the new engine starts with.
 *
 * Only files with this prefix belong to the engine. Files that were made
 * earlier (by the installer or by an older script) keep their own names and
 * are never touched, so a shop that upgrades keeps its old backups.
 */
export const BACKUP_PREFIX = 'wm-backup-';

/** The suffix an unusable backup gets instead of being deleted. */
export const INVALID_SUFFIX = '.invalid';

/** How many days of backups are kept. */
export const DEFAULT_KEEP_DAYS = 14;

/** The number of valid backups that are kept at the very least. */
export const DEFAULT_MIN_KEEP = 14;

export interface BackupFile {
  /** The file name, without the folder. */
  name: string;
  /** When the backup was made. */
  createdAt: Date;
  /** Whether a restore of the file into a temporary database worked. */
  valid: boolean;
}

export interface PruneOptions {
  /** The moment the plan is made for. */
  now: Date;
  /** How many days of backups are kept. */
  keepDays?: number;
  /** The number of valid backups that are kept at the very least. */
  minKeep?: number;
}

export interface PrunePlan {
  /** The files that may be removed. */
  prune: string[];
  /** The files that stay, with the reason why they stay. */
  keep: { name: string; reason: string }[];
  /** Why the plan is empty, when it is empty. */
  note?: string;
}

/** Whether the file was made by the new engine. */
export function isEngineBackup(name: string): boolean {
  return name.startsWith(BACKUP_PREFIX);
}

/** The name an unusable backup is kept under. */
export function quarantinedName(name: string): string {
  return name.endsWith(INVALID_SUFFIX) ? name : `${name}${INVALID_SUFFIX}`;
}

/**
 * The name a backup gets in the mirror folder.
 *
 * The name is the same as in the backup folder, so both folders can be
 * compared file by file.
 */
export function mirrorName(name: string): string {
  return name;
}

/**
 * Works out which backups may be removed.
 *
 * The rules are:
 *
 *  - a file that is not from the engine is never touched,
 *  - an unusable backup is never removed (it is quarantined instead),
 *  - when the newest backup is unusable nothing is removed at all, because
 *    the newest backup is the one the shop would restore from,
 *  - every usable backup of the last `keepDays` days stays,
 *  - at least `minKeep` usable backups stay, even when they are older,
 *  - the oldest backups are the ones that go.
 */
export function planPrune(files: BackupFile[], options: PruneOptions): PrunePlan {
  const keepDays = options.keepDays ?? DEFAULT_KEEP_DAYS;
  const minKeep = options.minKeep ?? DEFAULT_MIN_KEEP;

  const own = files.filter((file) => isEngineBackup(file.name));
  const keep: { name: string; reason: string }[] = [];
  const prune: string[] = [];

  const newest = own.reduce<BackupFile | null>(
    (latest, file) => (!latest || file.createdAt > latest.createdAt ? file : latest),
    null,
  );

  if (newest && !newest.valid) {
    return {
      prune: [],
      keep: own.map((file) => ({ name: file.name, reason: 'the newest backup is not usable' })),
      note: `The newest backup (${newest.name}) could not be restored, so nothing was removed.`,
    };
  }

  const usable = own.filter((file) => file.valid);
  const unusable = own.filter((file) => !file.valid);

  for (const file of unusable) {
    keep.push({ name: file.name, reason: 'it could not be restored, so it is kept for the shop' });
  }

  const cutoff = new Date(options.now.getTime() - keepDays * 24 * 60 * 60 * 1000);
  const withinWindow = usable.filter((file) => file.createdAt >= cutoff);
  const older = usable.filter((file) => file.createdAt < cutoff);

  // The backups of the last days stay, and the newest of the older ones stay
  // as well until there are enough of them.
  const needed = Math.max(0, minKeep - withinWindow.length);
  const sortedOlder = [...older].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const keptOlder = sortedOlder.slice(0, needed);
  const removedOlder = sortedOlder.slice(needed);

  for (const file of withinWindow) {
    keep.push({ name: file.name, reason: `it is one of the last ${keepDays} days` });
  }
  for (const file of keptOlder) {
    keep.push({ name: file.name, reason: `at least ${minKeep} usable backups are kept` });
  }
  for (const file of removedOlder) {
    prune.push(file.name);
  }

  prune.sort();
  keep.sort((a, b) => a.name.localeCompare(b.name));
  return { prune, keep };
}
