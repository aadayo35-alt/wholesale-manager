/**
 * The command line of the general ledger.
 *
 * Usage:
 *   bun run --cwd apps/server db:accounting -- backfill    # write the entries
 *   bun run --cwd apps/server db:accounting -- proof       # only show the proof
 *   bun run --cwd apps/server db:accounting -- trial       # the trial balance
 *   bun run --cwd apps/server db:accounting -- accounts    # the chart of accounts
 *
 * The backfill can be run as often as you like: every entry is written with
 * a source id, and the second run finds it and does nothing.
 */
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { config as loadEnv } from 'dotenv';
import { prisma } from '../lib/prisma.js';
import { collectProof, runBackfill } from '../services/accounting-backfill.service.js';
import { ensureChartOfAccounts, trialBalance } from '../services/accounting.service.js';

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

function printProof(proof: { what: string; books: number; expected: number; ok: boolean }[]) {
  console.log('');
  console.log('  What                                   Book        Expected');
  console.log('  --------------------------------------------------------------');
  for (const row of proof) {
    const mark = row.ok ? 'ok  ' : 'FAIL';
    console.log(
      `  ${mark} ${row.what.padEnd(34).slice(0, 34)} ${row.books.toFixed(2).padStart(10)} ${row.expected
        .toFixed(2)
        .padStart(12)}`,
    );
  }
  console.log('');
}

async function main() {
  const command = (process.argv[2] ?? 'proof').toLowerCase();

  if (command === 'backfill') {
    console.log('[accounting] writing the entries of the existing records...');
    const result = await runBackfill();
    console.log(`[accounting] entries written: ${result.written}, already there: ${result.skipped}`);
    console.log(
      `[accounting] total debits ${result.totals.debit.toFixed(2)}, total credits ${result.totals.credit.toFixed(2)}`,
    );
    printProof(result.proof);
    if (!result.ok) {
      console.error('[accounting] the proof did not pass. Please look at the lines marked FAIL.');
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'proof') {
    const proof = await collectProof();
    printProof(proof);
    if (!proof.every((row) => row.ok)) process.exitCode = 1;
    return;
  }

  if (command === 'trial') {
    const report = await trialBalance(prisma);
    console.log('');
    console.log('  Code  Account                       Debit        Credit      Balance');
    console.log('  ----------------------------------------------------------------------');
    for (const row of report.rows) {
      if (row.debit === 0 && row.credit === 0) continue;
      console.log(
        `  ${row.code} ${row.name.padEnd(28).slice(0, 28)} ${row.debit.toFixed(2).padStart(10)} ${row.credit
          .toFixed(2)
          .padStart(12)} ${row.balance.toFixed(2).padStart(12)}`,
      );
    }
    console.log('  ----------------------------------------------------------------------');
    console.log(
      `  ${'Total'.padEnd(33)} ${report.totalDebit.toFixed(2).padStart(10)} ${report.totalCredit
        .toFixed(2)
        .padStart(12)}`,
    );
    console.log('');
    console.log(report.balanced ? '[accounting] the book balances.' : '[accounting] the book does NOT balance.');
    if (!report.balanced) process.exitCode = 1;
    return;
  }

  if (command === 'accounts') {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));
    const accounts = await prisma.account.findMany({ orderBy: { code: 'asc' } });
    console.log('');
    for (const account of accounts) {
      console.log(
        `  ${account.code}  ${account.name.padEnd(30).slice(0, 30)} ${account.type.padEnd(10)} ${
          account.isActive ? '' : '(disabled)'
        }`,
      );
    }
    console.log('');
    return;
  }

  console.error(`[accounting] unknown command "${command}".`);
  console.error('[accounting] use one of: backfill, proof, trial, accounts.');
  process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error('[accounting] the run failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
