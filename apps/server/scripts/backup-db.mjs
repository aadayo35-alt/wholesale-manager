#!/usr/bin/env node
/**
 * Writes a plain SQL backup of the shop database.
 *
 * `pg_dump` is not always installed on the shop computer, so the tables are
 * read through the Prisma client and written out as INSERT statements. The
 * result can be restored with any PostgreSQL client.
 *
 * Usage:
 *   node scripts/backup-db.mjs [target-file]
 */
import { PrismaClient } from '@prisma/client';
import { mkdirSync, writeFileSync } from 'node:fs';
import path, { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = path.dirname(dirname(serverRoot));

// The environment lives in the repository root.
const { config: loadEnv } = await import('dotenv');
loadEnv({ path: path.join(repoRoot, '.env') });
loadEnv({ path: path.join(serverRoot, '.env'), override: true });

const target = path.resolve(
  process.argv[2] ?? path.join(repoRoot, 'backups', `wholesale_manager-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`),
);

const prisma = new PrismaClient();

/**
 * Writes a list of values as a PostgreSQL array.
 *
 * A list column (the categories of the shop) is written as ARRAY[...], so it
 * can be read back into the column without a cast.
 */
function arrayLiteral(values) {
  const items = values.map((entry) => literal(entry));
  return `ARRAY[${items.join(', ')}]`;
}

/** Quotes a value as a SQL literal. */
function literal(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return `'${value.toISOString()}'`;
  if (Array.isArray(value)) return arrayLiteral(value);
  // The money columns are decimals. They arrive as objects that print their
  // value, so they are written as plain numbers - quoting them would make the
  // line invalid for PostgreSQL.
  if (typeof value === 'object') {
    if (typeof value.toString === 'function' && value.toString !== Object.prototype.toString) {
      const text = value.toString();
      if (text !== '' && !Number.isNaN(Number(text))) return text;
    }
    return `'${JSON.stringify(value).replace(/'/g, "''")}'`;
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

try {
  const tables = await prisma.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'
      ORDER BY table_name`,
  );

  // A table has to come after the tables it points at, otherwise the foreign
  // keys refuse the rows. The order is worked out from the keys themselves.
  const foreignKeys = await prisma.$queryRawUnsafe(
    `SELECT tc.table_name AS "table", ccu.table_name AS "parent"
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`,
  );

  const names = tables.map((row) => row.table_name);
  const parents = new Map(names.map((name) => [name, new Set()]));
  for (const key of foreignKeys) {
    if (parents.has(key.table) && parents.has(key.parent)) {
      parents.get(key.table).add(key.parent);
    }
  }

  const ordered = [];
  const placed = new Set();
  while (ordered.length < names.length) {
    // The tables whose parents are all written already.
    const ready = names.filter(
      (name) => !placed.has(name) && [...parents.get(name)].every((parent) => placed.has(parent)),
    );
    // A cycle between tables would leave nothing ready. Then one table is
    // taken as it is, so the file stays complete.
    const batch = ready.length > 0 ? ready : names.filter((name) => !placed.has(name)).slice(0, 1);
    for (const name of batch) {
      ordered.push(name);
      placed.add(name);
    }
  }

  const lines = [
    '-- Wholesale Manager database backup',
    `-- Created at ${new Date().toISOString()}`,
    'BEGIN;',
    '',
  ];

  let rowCount = 0;
  for (const table of ordered) {
    const columns = await prisma.$queryRawUnsafe(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
        ORDER BY ordinal_position`,
      table,
    );
    const names = columns.map((column) => column.column_name);
    if (names.length === 0) continue;

    const rows = await prisma.$queryRawUnsafe(`SELECT ${names.map((n) => `"${n}"`).join(', ')} FROM "${table}"`);
    lines.push(`-- Table "${table}"`);

    for (const row of rows) {
      const values = names.map((name) => literal(row[name])).join(', ');
      lines.push(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${values});`);
      rowCount += 1;
    }
    lines.push('');
  }

  lines.push('COMMIT;', '');
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, lines.join('\n'), 'utf8');

  console.log(`[backup] ${rowCount} rows from ${ordered.length} tables written to ${target}`);
} finally {
  await prisma.$disconnect();
}
