/**
 * The rules of the backup folder.
 *
 * These tests need no database. They check that the engine keeps the backups
 * it should keep, removes only the ones it may remove, and never touches a
 * backup that was not made by the engine.
 */
import { describe, expect, test } from 'bun:test';
import {
  BACKUP_PREFIX,
  DEFAULT_KEEP_DAYS,
  DEFAULT_MIN_KEEP,
  isEngineBackup,
  planPrune,
  quarantinedName,
} from '../src/scripts/backup-policy.js';

const now = new Date('2027-01-15T12:00:00.000Z');

/** A backup of the engine that is `days` old. */
function old(days: number, id = 'old'): {
  name: string;
  createdAt: Date;
  valid: boolean;
} {
  return {
    name: `${BACKUP_PREFIX}${id}.sql`,
    createdAt: new Date(now.getTime() - days * 24 * 60 * 60 * 1000),
    valid: true,
  };
}

describe('the names of the backups', () => {
  test('only the files of the engine are recognised', () => {
    expect(isEngineBackup(`${BACKUP_PREFIX}2027-01-01.sql`)).toBe(true);
    expect(isEngineBackup('wholesale_manager-2027-01-01.sql')).toBe(false);
    expect(isEngineBackup('wholesale-manager-20270101.dump')).toBe(false);
  });

  test('an unusable backup is set aside, not deleted', () => {
    expect(quarantinedName(`${BACKUP_PREFIX}a.sql`)).toBe(`${BACKUP_PREFIX}a.sql.invalid`);
    // Setting aside twice does not add the suffix twice.
    expect(quarantinedName(`${BACKUP_PREFIX}a.sql.invalid`)).toBe(`${BACKUP_PREFIX}a.sql.invalid`);
  });

  test('the defaults are fourteen days and fourteen backups', () => {
    expect(DEFAULT_KEEP_DAYS).toBe(14);
    expect(DEFAULT_MIN_KEEP).toBe(14);
  });
});

describe('removing old backups', () => {
  test('the backups of the last fourteen days stay', () => {
    const files = [old(1, 'a'), old(5, 'b'), old(10, 'c')];
    const plan = planPrune(files, { now });
    expect(plan.prune).toEqual([]);
    expect(plan.keep).toHaveLength(3);
  });

  test('a backup that is older than fourteen days goes, when enough stay', () => {
    const files = Array.from({ length: 16 }, (_, index) => old(index + 1, `f${index}`));
    const plan = planPrune(files, { now });
    // Two of the sixteen are removed, because fourteen are kept.
    expect(plan.prune).toHaveLength(2);
    expect(plan.prune).toEqual([`${BACKUP_PREFIX}f14.sql`, `${BACKUP_PREFIX}f15.sql`]);
  });

  test('at least fourteen valid backups stay, even when they are old', () => {
    const files = Array.from({ length: 14 }, (_, index) => old(30 + index, `f${index}`));
    const plan = planPrune(files, { now });
    expect(plan.prune).toEqual([]);
    expect(plan.keep).toHaveLength(14);
  });

  test('a backup of another program is never removed', () => {
    const files = [
      {
        name: 'wholesale_manager-2026-01-01.sql',
        createdAt: new Date(now.getTime() - 100 * 24 * 60 * 60 * 1000),
        valid: true,
      },
      old(1, 'mine'),
    ];
    const plan = planPrune(files, { now });
    expect(plan.prune).not.toContain('wholesale_manager-2026-01-01.sql');
    expect(plan.keep.some((entry) => entry.name === 'wholesale_manager-2026-01-01.sql')).toBe(
      false,
    );
  });

  test('a backup that could not be restored is never removed', () => {
    const files = Array.from({ length: 20 }, (_, index) => old(30 + index, `f${index}`));
    files.push({
      name: `${BACKUP_PREFIX}broken.sql`,
      createdAt: new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000),
      valid: false,
    });
    const plan = planPrune(files, { now });
    expect(plan.prune).not.toContain(`${BACKUP_PREFIX}broken.sql`);
  });

  test('nothing is removed when the newest backup could not be restored', () => {
    const files = Array.from({ length: 20 }, (_, index) => old(30 + index, `f${index}`));
    files.push({
      name: `${BACKUP_PREFIX}broken.sql`,
      createdAt: new Date(now.getTime() - 1 * 60 * 1000),
      valid: false,
    });
    const plan = planPrune(files, { now });
    expect(plan.prune).toEqual([]);
    expect(plan.note).toContain('nothing was removed');
  });

  test('a newer unusable backup keeps the old ones as well', () => {
    const files = Array.from({ length: 20 }, (_, index) => old(30 + index, `f${index}`));
    files.push({
      name: `${BACKUP_PREFIX}broken.sql`,
      createdAt: new Date(now.getTime() - 1 * 60 * 1000),
      valid: false,
    });
    const plan = planPrune(files, { now });
    // All the old ones stay, because the newest one cannot be restored.
    expect(plan.keep.length).toBeGreaterThanOrEqual(20);
  });

  test('the number of days and the number of backups can be changed', () => {
    const files = [old(3, 'a'), old(9, 'b'), old(20, 'c'), old(25, 'd')];
    const plan = planPrune(files, { now, keepDays: 7, minKeep: 1 });
    expect(plan.prune).toEqual([
      `${BACKUP_PREFIX}b.sql`,
      `${BACKUP_PREFIX}c.sql`,
      `${BACKUP_PREFIX}d.sql`,
    ]);
  });
});
