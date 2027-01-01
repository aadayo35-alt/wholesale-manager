/**
 * Writing the dump of the shop database.
 *
 * The dump is written as plain SQL INSERT statements, so it can be read back
 * with any PostgreSQL client. The tables are written in the order of their
 * foreign keys, so the file can be restored without the database refusing the
 * rows.
 */
import type { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'node:fs';

export interface DumpResult {
  /** The file the dump was written to. */
  file: string;
  /** How many rows were written. */
  rows: number;
  /** How many tables were written. */
  tables: number;
}

/**
 * Writes a list of values as a PostgreSQL array.
 *
 * A list column (the categories of the shop) is written as ARRAY[...], so it
 * can be read back into the column without a cast.
 */
function arrayLiteral(values: unknown[]): string {
  const items = values.map((entry) => literal(entry));
  return `ARRAY[${items.join(', ')}]`;
}

/** Quotes a value as a SQL literal. */
export function literal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return `'${value.toISOString()}'`;
  if (Array.isArray(value)) return arrayLiteral(value);
  // The money columns are decimals. They arrive as objects that print their
  // value, so they are written as plain numbers - quoting them would make the
  // line invalid for PostgreSQL.
  if (typeof value === 'object') {
    if (
      typeof (value as { toString?: unknown }).toString === 'function' &&
      (value as { toString: unknown }).toString !== Object.prototype.toString
    ) {
      const text = (value as { toString(): string }).toString();
      if (text !== '' && !Number.isNaN(Number(text))) return text;
    }
    return `'${JSON.stringify(value).replace(/'/g, "''")}'`;
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * The tables of the database in the order they can be written in.
 *
 * A table has to come after the tables it points at, otherwise the foreign
 * keys refuse the rows. The order is worked out from the keys themselves.
 */
export async function orderedTables(prisma: PrismaClient): Promise<string[]> {
  const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'
      ORDER BY table_name`,
  );

  const foreignKeys = await prisma.$queryRawUnsafe<{ table: string; parent: string }[]>(
    `SELECT tc.table_name AS "table", ccu.table_name AS "parent"
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`,
  );

  const names = tables.map((row) => row.table_name);
  const parents = new Map<string, Set<string>>(names.map((name) => [name, new Set<string>()]));
  for (const key of foreignKeys) {
    if (parents.has(key.table) && parents.has(key.parent)) {
      parents.get(key.table)!.add(key.parent);
    }
  }

  const ordered: string[] = [];
  const placed = new Set<string>();
  while (ordered.length < names.length) {
    // The tables whose parents are all written already.
    const ready = names.filter(
      (name) => !placed.has(name) && [...parents.get(name)!].every((parent) => placed.has(parent)),
    );
    // A cycle between tables would leave nothing ready. Then one table is
    // taken as it is, so the file stays complete.
    const batch = ready.length > 0 ? ready : names.filter((name) => !placed.has(name)).slice(0, 1);
    for (const name of batch) {
      ordered.push(name);
      placed.add(name);
    }
  }
  return ordered;
}

/** The rows of a table, read as plain values. */
async function readTable(
  prisma: PrismaClient,
  table: string,
): Promise<{ columns: string[]; rows: Record<string, unknown>[] }> {
  const columns = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY ordinal_position`,
    table,
  );
  const names = columns.map((column) => column.column_name);
  if (names.length === 0) return { columns: [], rows: [] };

  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${names.map((name) => `"${name}"`).join(', ')} FROM "${table}"`,
  );
  return { columns: names, rows };
}

/**
 * Writes the whole database to a file.
 *
 * The file is written with the tables in the order of their foreign keys, so
 * it can be restored into an empty database.
 */
export async function writeDump(prisma: PrismaClient, file: string): Promise<DumpResult> {
  const tables = await orderedTables(prisma);
  const lines = [
    '-- Wholesale Manager database backup',
    `-- Created at ${new Date().toISOString()}`,
    'BEGIN;',
    '',
  ];

  let rowCount = 0;
  for (const table of tables) {
    const { columns, rows } = await readTable(prisma, table);
    if (columns.length === 0) continue;

    lines.push(`-- Table "${table}"`);
    for (const row of rows) {
      const values = columns.map((name) => literal(row[name])).join(', ');
      lines.push(
        `INSERT INTO "${table}" (${columns.map((name) => `"${name}"`).join(', ')}) VALUES (${values});`,
      );
      rowCount += 1;
    }
    lines.push('');
  }

  lines.push('COMMIT;', '');
  writeFileSync(file, lines.join('\n'), 'utf8');
  return { file, rows: rowCount, tables: tables.length };
}
