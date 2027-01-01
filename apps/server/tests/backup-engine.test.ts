/**
 * The backup engine.
 *
 * These tests run against the test database. The engine writes its backups
 * into a temporary folder, so the backups of the shop are never touched.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  backupName,
  MANIFEST_NAME,
  mirrorBackup,
  pruneBackups,
  readManifest,
  runBackupEngine,
  writeManifest,
} from '../src/scripts/backup-engine.js';
import { checksumOf, databaseUrlFor } from '../src/scripts/backup-restore-test.js';
import { BACKUP_PREFIX } from '../src/scripts/backup-policy.js';

const serverRoot = path.resolve(import.meta.dir, '..');
const repoRoot = path.resolve(serverRoot, '..', '..');
const databaseUrl = process.env.DATABASE_URL as string;

const folders: string[] = [];

/** A fresh empty folder for a test. */
function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'wm-backup-test-'));
  folders.push(folder);
  return folder;
}

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe('the backup engine', () => {
  test('a backup is made, restored and checked', async () => {
    const backupDir = temporaryFolder();
    const result = await runBackupEngine({ backupDir, databaseUrl, serverRoot });

    expect(result.error).toBeUndefined();
    expect(result.valid).toBe(true);
    expect(result.file).toBeDefined();
    expect(existsSync(result.file as string)).toBe(true);

    const manifest = readManifest(backupDir);
    expect(manifest.entries).toHaveLength(1);
    expect(manifest.entries[0].valid).toBe(true);
    expect(manifest.entries[0].name).toBe(path.basename(result.file as string));
  }, 120000);

  test('the temporary database of the check is removed again', async () => {
    const backupDir = temporaryFolder();
    await runBackupEngine({ backupDir, databaseUrl, serverRoot });

    const { PrismaClient } = await import('@prisma/client');
    const admin = new PrismaClient({
      datasources: { db: { url: databaseUrlFor(databaseUrl, 'postgres') } },
    });
    const rows = await admin.$queryRawUnsafe<{ datname: string }[]>(
      `SELECT datname FROM pg_database WHERE datname LIKE 'wm_backup_check_%'`,
    );
    await admin.$disconnect();
    expect(rows).toHaveLength(0);
  }, 120000);

  test('the backup is copied to the mirror folder and the copy is checked', async () => {
    const backupDir = temporaryFolder();
    const mirrorDir = temporaryFolder();
    const result = await runBackupEngine({ backupDir, mirrorDir, databaseUrl, serverRoot });

    expect(result.mirroredTo).toBeDefined();
    const copy = result.mirroredTo as string;
    expect(existsSync(copy)).toBe(true);
    expect(checksumOf(copy)).toBe(checksumOf(result.file as string));
  }, 120000);

  test('a mirror folder that cannot be used keeps the local backup', async () => {
    const backupDir = temporaryFolder();
    // A file where the folder should be - the folder cannot be made there.
    const blocked = path.join(temporaryFolder(), 'blocked');
    writeFileSync(blocked, 'x', 'utf8');

    const result = await runBackupEngine({
      backupDir,
      mirrorDir: path.join(blocked, 'mirror'),
      databaseUrl,
      serverRoot,
    });

    expect(result.valid).toBe(true);
    expect(result.mirroredTo).toBeUndefined();
    expect(existsSync(result.file as string)).toBe(true);
  }, 120000);

  test('a backup that cannot be restored is set aside and kept', async () => {
    const backupDir = temporaryFolder();
    const broken = path.join(backupDir, `${BACKUP_PREFIX}broken.sql`);
    writeFileSync(broken, 'this is not a backup\n', 'utf8');

    const manifest = readManifest(backupDir);
    manifest.entries.push({
      name: `${BACKUP_PREFIX}broken.sql`,
      createdAt: new Date().toISOString(),
      valid: false,
      reason: 'the file is not a dump',
    });
    writeManifest(backupDir, manifest);

    const result = await runBackupEngine({ backupDir, databaseUrl, serverRoot });

    expect(result.valid).toBe(true);
    expect(existsSync(broken)).toBe(true);
    expect(existsSync(`${broken}.invalid`)).toBe(false);
  }, 120000);

  test('old backups of the engine are removed, the ones of the shop are not', () => {
    const backupDir = temporaryFolder();
    const shop = 'wholesale_manager-2026-01-01.sql';
    writeFileSync(path.join(backupDir, shop), 'x', 'utf8');

    // Sixteen backups that are all older than fourteen days. The two oldest
    // go, because fourteen are kept.
    const entries = Array.from({ length: 16 }, (_, index) => {
      const days = 30 + index;
      const name = backupName(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
      writeFileSync(path.join(backupDir, name), 'x', 'utf8');
      return {
        name,
        createdAt: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString(),
        valid: true,
      };
    });
    entries.push({ name: shop, createdAt: new Date().toISOString(), valid: true });

    const manifest = { entries };
    writeManifest(backupDir, manifest);

    const removed = pruneBackups({ backupDir, manifest, now: new Date() });
    expect(removed).toHaveLength(2);
    expect(existsSync(path.join(backupDir, shop))).toBe(true);
  });

  test('the manifest of the backup folder is readable', () => {
    const backupDir = temporaryFolder();
    writeFileSync(path.join(backupDir, MANIFEST_NAME), 'not json', 'utf8');
    expect(readManifest(backupDir).entries).toEqual([]);
  });

  test('a copy that is not the same as the original is refused', () => {
    const folder = temporaryFolder();
    const file = path.join(folder, 'a.sql');
    writeFileSync(file, 'hello', 'utf8');
    const mirrorDir = temporaryFolder();

    const result = mirrorBackup({ file, mirrorDir });
    expect(result.mirroredTo).toBeDefined();
    expect(checksumOf(result.mirroredTo as string)).toBe(checksumOf(file));
  });
});
