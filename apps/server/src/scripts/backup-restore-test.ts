/**
 * Proving that a backup file can really be restored.
 *
 * A backup is only worth keeping when it can be read back. This module
 * restores a backup file into a fresh temporary database and compares the
 * rows with the shop database. The temporary database is created with a name
 * that starts with a fixed prefix and it is only removed when it is the one
 * this module made, so nothing else in the server is ever touched.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/** The prefix of the temporary databases this module creates. */
export const TEMP_DATABASE_PREFIX = 'wm_backup_check_';

export interface RestoreResult {
  /** Whether the file could be restored. */
  ok: boolean;
  /** The tables and their row counts after the restore. */
  tables: Record<string, number>;
  /** What went wrong, when something went wrong. */
  error?: string;
  /** The temporary database that was used. */
  temporaryDatabase: string;
}

/** A name for the temporary database, unique for this moment. */
export function temporaryDatabaseName(moment = Date.now()): string {
  const stamp = new Date(moment).toISOString().replace(/[^0-9]/g, '');
  return `${TEMP_DATABASE_PREFIX}${stamp}_${Math.floor(Math.random() * 100000)}`;
}

/** The checksum of a file, used to compare a copy with its original. */
export function checksumOf(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** The connection string of another database on the same server. */
export function databaseUrlFor(databaseUrl: string, database: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

/** The rows of every table, so two databases can be compared. */
async function tableCounts(prisma: PrismaClient): Promise<Record<string, number>> {
  const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'
      ORDER BY table_name`,
  );

  const counts: Record<string, number> = {};
  for (const { table_name: table } of tables) {
    const rows = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT COUNT(*)::bigint AS count FROM "${table}"`,
    );
    counts[table] = Number(rows[0]?.count ?? 0);
  }
  return counts;
}

/**
 * Removes a temporary database.
 *
 * The name has to start with the prefix of this module, otherwise the
 * database is left alone. That way a wrong name can never take the shop
 * database away.
 */
export async function dropTemporaryDatabase(
  adminUrl: string,
  database: string,
): Promise<boolean> {
  if (!database.startsWith(TEMP_DATABASE_PREFIX)) return false;
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${database}"`);
    return true;
  } finally {
    await admin.$disconnect();
  }
}

/**
 * Restores a backup file into a fresh temporary database and compares it with
 * the shop database.
 *
 * The temporary database is always removed again, also when the restore
 * fails.
 */
export async function restoreAndCompare(options: {
  file: string;
  databaseUrl: string;
  /** The folder with the Prisma migrations. */
  serverRoot: string;
  /** The rows of the shop database, to compare with. */
  expected?: Record<string, number>;
}): Promise<RestoreResult> {
  const { file, databaseUrl, serverRoot } = options;
  const temporaryDatabase = temporaryDatabaseName();
  const adminUrl = databaseUrlFor(databaseUrl, 'postgres');
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });

  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${temporaryDatabase}"`);
    await admin.$executeRawUnsafe(`CREATE DATABASE "${temporaryDatabase}"`);
  } catch (error) {
    await admin.$disconnect();
    return {
      ok: false,
      tables: {},
      error: `The temporary database could not be created: ${(error as Error).message}`,
      temporaryDatabase,
    };
  } finally {
    await admin.$disconnect();
  }

  try {
    // The tables have to exist before the rows can be put in.
    const migrate = spawnSync(
      process.execPath,
      [path.join(serverRoot, 'scripts', 'prisma-cli.mjs'), 'migrate', 'deploy'],
      {
        cwd: serverRoot,
        env: { ...process.env, DATABASE_URL: databaseUrlFor(databaseUrl, temporaryDatabase) },
        encoding: 'utf8',
      },
    );
    if (migrate.status !== 0) {
      return {
        ok: false,
        tables: {},
        error: `The migrations could not be applied to the temporary database: ${migrate.stderr}`,
        temporaryDatabase,
      };
    }

    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('INSERT INTO'));

    const restored = new PrismaClient({
      datasources: { db: { url: databaseUrlFor(databaseUrl, temporaryDatabase) } },
    });
    try {
      for (const line of lines) {
        await restored.$executeRawUnsafe(line);
      }
      const tables = await tableCounts(restored);
      const expected = options.expected ?? {};
      const mismatches = Object.keys(expected).filter(
        (table) => expected[table] !== (tables[table] ?? 0),
      );
      if (mismatches.length > 0) {
        return {
          ok: false,
          tables,
          error: `The restored database does not have the same rows: ${mismatches
            .map((table) => `${table} ${expected[table]} instead of ${tables[table] ?? 0}`)
            .join(', ')}`,
          temporaryDatabase,
        };
      }
      return { ok: true, tables, temporaryDatabase };
    } finally {
      await restored.$disconnect();
    }
  } catch (error) {
    return {
      ok: false,
      tables: {},
      error: (error as Error).message,
      temporaryDatabase,
    };
  } finally {
    await dropTemporaryDatabase(adminUrl, temporaryDatabase);
  }
}
