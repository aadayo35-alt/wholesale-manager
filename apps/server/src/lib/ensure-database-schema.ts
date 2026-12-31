/**
 * Checks that the database really has the columns the schema describes.
 *
 * A migration file in the repository does not mean the column exists in the
 * database of the shop computer: the migrations have to be applied there
 * first. When that did not happen, every query that touches the missing
 * column fails with
 *
 *   "The column `Sale.creditedAmount` does not exist in the current database"
 *
 * (Prisma error P2022), which breaks the dashboard and the list pages.
 *
 * This module compares the schema with the actual columns of the database
 * and applies the pending migrations when they are missing.
 *
 * It must not import `@prisma/client` at the top: the Prisma client is set up
 * separately, and the comparison runs before the application starts.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { logger } from './logger.js';
import { modelsAndFieldsFromSchema } from './prisma-schema.js';

/** The schema file of the installation. */
function findSchemaFile(): string | null {
  const candidates = [
    path.join(env.serverRoot, 'prisma', 'schema.prisma'),
    path.join(env.repoRoot, 'prisma', 'schema.prisma'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** The tables and their columns that the database actually has. */
async function readDatabaseColumns(): Promise<Map<string, Set<string>>> {
  const { prisma } = await import('./prisma.js');

  const rows = await prisma.$queryRawUnsafe<{ table_name: string; column_name: string }[]>(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public'`,
  );

  const tables = new Map<string, Set<string>>();
  for (const row of rows) {
    const columns = tables.get(row.table_name) ?? new Set<string>();
    columns.add(row.column_name);
    tables.set(row.table_name, columns);
  }
  return tables;
}

/** The columns the schema asks for but the database does not have. */
function missingColumns(
  schema: Map<string, Set<string>>,
  database: Map<string, Set<string>>,
): string[] {
  const missing: string[] = [];

  for (const [model, fields] of schema) {
    const columns = database.get(model);
    if (!columns) {
      // The whole table is missing, which the migrations also create.
      missing.push(model);
      continue;
    }
    for (const field of fields) {
      if (!columns.has(field)) {
        missing.push(`${model}.${field}`);
      }
    }
  }

  return missing;
}

/**
 * The entry point of the Prisma CLI.
 *
 * The install layout differs between npm and bun, so the file is looked up
 * instead of being hard coded.
 */
function findPrismaCli(): string | null {
  const candidates = [
    path.join(env.serverRoot, 'node_modules', 'prisma', 'build', 'index.js'),
    path.join(env.repoRoot, 'node_modules', 'prisma', 'build', 'index.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Applies the migrations that are waiting in the migrations folder. */
function applyMigrations(): boolean {
  const cli = findPrismaCli();
  if (!cli) {
    logger.error('The Prisma CLI could not be found, so the migrations cannot be applied');
    return false;
  }

  const result = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], {
    cwd: env.serverRoot,
    stdio: 'inherit',
    env: { ...process.env },
  });
  return result.status === 0;
}

/**
 * The SQL that adds the columns the database is missing.
 *
 * `prisma migrate diff` compares the database with the schema and returns
 * the statements that close the gap. Only the statements that add something
 * are used - a statement that would remove a column or a table is never
 * applied, so no data can get lost.
 */
function readAddColumnStatements(schemaPath: string): string[] {
  const cli = findPrismaCli();
  if (!cli) return [];

  const result = spawnSync(
    process.execPath,
    [cli, 'migrate', 'diff', '--from-url', env.DATABASE_URL, '--to-schema-datamodel', schemaPath, '--script'],
    { cwd: env.serverRoot, encoding: 'utf8', env: { ...process.env } },
  );
  if (result.status !== 0 || !result.stdout) return [];

  const statements = result.stdout
    .split(';')
    // The comment lines that Prisma puts above every statement are removed,
    // otherwise the statement would look like a comment and be skipped.
    .map((statement) =>
      statement
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim(),
    )
    .filter((statement) => statement.length > 0);

  return statements.filter(
    (statement) =>
      /^\s*ALTER\s+TABLE\s+.*\s+ADD\s+(COLUMN|CONSTRAINT|PRIMARY)/i.test(statement) ||
      /^\s*CREATE\s+(TABLE|UNIQUE\s+INDEX|INDEX)/i.test(statement),
  );
}

/**
 * Adds the missing columns directly.
 *
 * This is the fallback for a database that is recorded as migrated but does
 * not have the column (a drift): `prisma migrate deploy` has nothing left to
 * do in that case. The statements only ever add a column with its default,
 * so the existing rows keep their values.
 */
async function addMissingColumns(schemaPath: string): Promise<boolean> {
  const statements = readAddColumnStatements(schemaPath);
  if (statements.length === 0) return false;

  const { prisma } = await import('./prisma.js');
  try {
    for (const statement of statements) {
      logger.info('Adding the missing column to the database', { statement });
      await prisma.$executeRawUnsafe(statement);
    }
    return true;
  } catch (error) {
    logger.error('The missing columns could not be added', {
      message: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Brings the credited amount of the existing rows back in line with the
 * recorded returns.
 *
 * The column is added with the default 0. When goods were returned against
 * an invoice before the column existed, that invoice already carries a
 * return, so its credited amount is the value of the returned goods - not 0.
 * Only the invoices that really have a return are touched, and they get the
 * same numbers the application itself would give them (including the balance
 * and the payment status).
 */
async function recalculateCreditedAmounts(): Promise<void> {
  const { prisma } = await import('./prisma.js');
  const { balanceOf, paymentStatusOf } = await import('../services/invoice-balance.js');

  // A sale return credits the value of the returned goods including the tax,
  // a purchase return credits the subtotal - the same rule the services use.
  const saleCredits = new Map<string, number>();
  for (const saleReturn of await prisma.saleReturn.findMany({ where: { saleId: { not: null } } })) {
    if (!saleReturn.saleId) continue;
    saleCredits.set(
      saleReturn.saleId,
      (saleCredits.get(saleReturn.saleId) ?? 0) + Number(saleReturn.total),
    );
  }

  for (const [saleId, credited] of saleCredits) {
    const sale = await prisma.sale.findUnique({ where: { id: saleId } });
    if (!sale) continue;
    const amounts = {
      total: Number(sale.total),
      creditedAmount: credited,
      paidAmount: Number(sale.paidAmount),
    };
    await prisma.sale.update({
      where: { id: sale.id },
      data: {
        creditedAmount: credited.toFixed(2),
        balance: balanceOf(amounts).toFixed(2),
        paymentStatus: paymentStatusOf(amounts),
      },
    });
  }

  const purchaseCredits = new Map<string, number>();
  for (const purchaseReturn of await prisma.purchaseReturn.findMany({ where: { purchaseId: { not: null } } })) {
    if (!purchaseReturn.purchaseId) continue;
    purchaseCredits.set(
      purchaseReturn.purchaseId,
      (purchaseCredits.get(purchaseReturn.purchaseId) ?? 0) + Number(purchaseReturn.subtotal),
    );
  }

  for (const [purchaseId, credited] of purchaseCredits) {
    const purchase = await prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase) continue;
    const amounts = {
      total: Number(purchase.total),
      creditedAmount: credited,
      paidAmount: Number(purchase.paidAmount),
    };
    await prisma.purchase.update({
      where: { id: purchase.id },
      data: {
        creditedAmount: credited.toFixed(2),
        balance: balanceOf(amounts).toFixed(2),
        paymentStatus: paymentStatusOf(amounts),
      },
    });
  }
}

/**
 * Makes sure the database matches the schema.
 *
 * @throws When the columns are still missing after the migrations were
 *   applied, with the command that fixes it.
 */
export async function ensureDatabaseSchemaIsCurrent(): Promise<void> {
  const schemaPath = findSchemaFile();
  if (!schemaPath) return;

  const expected = modelsAndFieldsFromSchema(schemaPath);
  let missing = missingColumns(expected, await readDatabaseColumns());

  if (missing.length === 0) return;

  logger.warn('The database is missing columns of the schema, applying the migrations', {
    missing: missing.slice(0, 10),
  });

  if (!applyMigrations()) {
    logger.error(
      'The pending migrations could not be applied. Run "bun run db:deploy" in apps/server and start the server again.',
    );
    throw new Error(
      `The database is missing columns (${missing.slice(0, 5).join(', ')}) and the migrations could not be applied. ` +
        'Run "bun run db:deploy" in apps/server and start the server again.',
    );
  }

  missing = missingColumns(expected, await readDatabaseColumns());
  if (missing.length === 0) {
    logger.info('The pending migrations were applied, the database matches the schema again');
    await recalculateCreditedAmounts();
    return;
  }

  // The migrations were applied but the column is still missing: the database
  // was recorded as migrated without the column really being there. Adding
  // the column with its default closes the gap and keeps the existing rows.
  logger.warn('The migrations did not add the missing columns, adding them directly', {
    missing: missing.slice(0, 10),
  });
  await addMissingColumns(schemaPath);

  missing = missingColumns(expected, await readDatabaseColumns());
  if (missing.length === 0) {
    logger.info('The missing columns were added, the database matches the schema again');
    await recalculateCreditedAmounts();
    return;
  }

  const details = missing.slice(0, 10).join(', ');
  logger.error('The database is still missing columns', { missing: missing.slice(0, 10) });
  throw new Error(
    `The database is missing columns (${details}) even after the migrations were applied. ` +
      'Check the DATABASE_URL in the .env file and run "bun run db:deploy" in apps/server.',
  );
}
