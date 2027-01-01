/**
 * The general ledger of the shop.
 *
 * Every financial event of the shop is written here as a journal entry: a
 * header (the entry) and at least two lines (the debits and the credits). The
 * sum of the debits of an entry is always equal to the sum of its credits -
 * the posting code refuses an entry that does not balance.
 *
 * Two ideas make the book trustworthy:
 *
 *  - **Nothing is deleted.** A cancelled invoice gets a reversing entry that
 *    points back at the original one, so the trail of the money is never
 *    broken.
 *  - **The khata is a view of the same rows.** A line of a customer carries
 *    the customer and the account `1100 Customer Receivables`. The balance of
 *    the control account is the sum of those very lines, so the party balance
 *    and the control account cannot drift apart - there is no second posting
 *    that could disagree with the first.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import {
  ACCOUNT_CODES,
  PAYMENT_METHOD_ACCOUNTS,
  type AccountCode,
  type JournalSourceType,
} from '@wholesale/constants';

export type Tx = Prisma.TransactionClient;

/**
 * The part of Prisma the ledger needs.
 *
 * The read helpers work with a transaction and with the plain client alike,
 * so they accept only the models they use.
 */
export type LedgerDb = Pick<Prisma.TransactionClient, 'account' | 'journalEntry' | 'journalLine'>;

/**
 * The chart of accounts of the shop.
 *
 * The codes never change, because the entries of the past point at them. The
 * owner can add more accounts (a second bank account for example) and can
 * disable one that is not used any more.
 */
export interface ChartAccount {
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE' | 'INVENTORY';
  isCash?: boolean;
  isBank?: boolean;
}

export const CHART_OF_ACCOUNTS: ChartAccount[] = [
  { code: ACCOUNT_CODES.CASH, name: 'Cash in Hand', type: 'ASSET', isCash: true },
  { code: ACCOUNT_CODES.BANK, name: 'Bank', type: 'ASSET', isBank: true },
  { code: ACCOUNT_CODES.EASYPAISA, name: 'Easypaisa', type: 'ASSET', isBank: true },
  { code: ACCOUNT_CODES.JAZZCASH, name: 'JazzCash', type: 'ASSET', isBank: true },
  { code: ACCOUNT_CODES.CUSTOMER_RECEIVABLES, name: 'Customer Receivables', type: 'ASSET' },
  { code: ACCOUNT_CODES.CUSTOMER_ADVANCES, name: 'Customer Advances', type: 'LIABILITY' },
  { code: ACCOUNT_CODES.SUPPLIER_ADVANCES, name: 'Supplier Advances', type: 'ASSET' },
  { code: ACCOUNT_CODES.INVENTORY, name: 'Inventory', type: 'INVENTORY' },
  { code: ACCOUNT_CODES.SUPPLIER_PAYABLES, name: 'Supplier Payables', type: 'LIABILITY' },
  { code: ACCOUNT_CODES.UNAPPLIED_PAYMENTS, name: 'Unapplied Payments', type: 'LIABILITY' },
  { code: ACCOUNT_CODES.TAX_PAYABLE, name: 'Tax Payable', type: 'LIABILITY' },
  { code: ACCOUNT_CODES.OPENING_BALANCE_EQUITY, name: 'Opening Balance Equity', type: 'EQUITY' },
  { code: ACCOUNT_CODES.OWNER_CAPITAL, name: 'Owner Capital', type: 'EQUITY' },
  { code: ACCOUNT_CODES.OWNER_DRAWINGS, name: 'Owner Drawings', type: 'EQUITY' },
  { code: ACCOUNT_CODES.SALES_REVENUE, name: 'Sales Revenue', type: 'REVENUE' },
  { code: ACCOUNT_CODES.SALES_RETURNS, name: 'Sales Returns', type: 'REVENUE' },
  { code: ACCOUNT_CODES.COST_OF_GOODS_SOLD, name: 'Cost of Goods Sold', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.PURCHASE_RETURNS, name: 'Purchase Returns', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.EXPENSES, name: 'Expenses', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.SALARIES, name: 'Salaries', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.RENT, name: 'Rent', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.INVENTORY_LOSS, name: 'Inventory Loss', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.CASH_OVER_SHORT, name: 'Cash Over / Short', type: 'EXPENSE' },
  { code: ACCOUNT_CODES.BANK_CHARGES, name: 'Bank Charges', type: 'EXPENSE' },
];

/** One line of a journal entry that is about to be written. */
export interface JournalLineInput {
  /** The code of the account, for example "1100". */
  accountCode: string;
  /** The customer or the supplier this line belongs to. */
  partyId?: string | null;
  debit?: number;
  credit?: number;
  memo?: string | null;
}

/** An entry that is about to be written. */
export interface JournalEntryInput {
  date?: Date;
  memo?: string | null;
  sourceType: JournalSourceType;
  sourceId: string;
  lines: JournalLineInput[];
  createdById?: string | null;
}

/** The result of a posting. */
export interface PostResult {
  id: string;
  number: string;
  /** True when the entry was already there and nothing was written. */
  skipped: boolean;
}

/** The two sides of the money, rounded to paisa. */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Makes sure that every account of the chart is in the book.
 *
 * It is safe to run as often as you like: an account that is already there is
 * left alone, and an account that was disabled by the owner stays disabled.
 */
export async function ensureChartOfAccounts(tx: Tx): Promise<void> {
  for (const account of CHART_OF_ACCOUNTS) {
    await tx.account.upsert({
      where: { code: account.code },
      update: {},
      create: {
        code: account.code,
        name: account.name,
        type: account.type,
        isCash: account.isCash ?? false,
        isBank: account.isBank ?? false,
        isActive: true,
      },
    });
  }
}

/** The next number of a journal entry, for example "JE-2026-0001". */
export async function nextJournalNumber(tx: Tx): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `JE-${year}-`;
  const last = await tx.journalEntry.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: 'desc' },
    select: { number: true },
  });

  const lastSequence = last ? Number.parseInt(last.number.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSequence + 1).padStart(4, '0')}`;
}

/**
 * Writes a journal entry.
 *
 * The entry is refused when it does not balance, when it has fewer than two
 * lines, or when a line has both a debit and a credit. Writing the same
 * source twice does nothing the second time, so a script can be run twice.
 */
export async function postEntry(tx: Tx, input: JournalEntryInput): Promise<PostResult> {
  const existing = await tx.journalEntry.findUnique({
    where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } },
    select: { id: true, number: true },
  });
  if (existing) {
    return { id: existing.id, number: existing.number, skipped: true };
  }

  const lines = input.lines.filter(
    (line) => round2(line.debit ?? 0) !== 0 || round2(line.credit ?? 0) !== 0,
  );
  if (lines.length < 2) {
    throw AppError.badRequest('A journal entry needs at least two lines');
  }

  for (const line of lines) {
    if (round2(line.debit ?? 0) !== 0 && round2(line.credit ?? 0) !== 0) {
      throw AppError.badRequest(`The line of ${line.accountCode} has both a debit and a credit`);
    }
    if (round2(line.debit ?? 0) < 0 || round2(line.credit ?? 0) < 0) {
      throw AppError.badRequest(`The line of ${line.accountCode} has a negative amount`);
    }
  }

  const totalDebit = round2(lines.reduce((sum, line) => sum + (line.debit ?? 0), 0));
  const totalCredit = round2(lines.reduce((sum, line) => sum + (line.credit ?? 0), 0));
  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw AppError.badRequest(
      `The entry does not balance: debits ${totalDebit.toFixed(2)} against credits ${totalCredit.toFixed(2)}`,
    );
  }

  const accountCodes = [...new Set(lines.map((line) => line.accountCode))];
  const accounts = await tx.account.findMany({
    where: { code: { in: accountCodes } },
    select: { id: true, code: true },
  });
  const byCode = new Map(accounts.map((account) => [account.code, account.id]));
  const missing = accountCodes.filter((code) => !byCode.has(code));
  if (missing.length > 0) {
    throw AppError.badRequest(`These accounts are not in the book: ${missing.join(', ')}`);
  }

  const number = await nextJournalNumber(tx);
  const created = await tx.journalEntry.create({
    data: {
      number,
      date: input.date ?? new Date(),
      memo: input.memo ?? null,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      createdById: input.createdById ?? null,
      lines: {
        create: lines.map((line) => ({
          accountId: byCode.get(line.accountCode)!,
          partyId: line.partyId ?? null,
          debit: round2(line.debit ?? 0),
          credit: round2(line.credit ?? 0),
          memo: line.memo ?? null,
        })),
      },
    },
    select: { id: true, number: true },
  });

  return { id: created.id, number: created.number, skipped: false };
}

/**
 * Writes the entry that undoes another one.
 *
 * The debits and the credits of the old entry are swapped. The old entry
 * points at the new one, so the reader of the book can see that it was
 * cancelled. Nothing is ever deleted.
 */
export async function reverseEntry(
  tx: Tx,
  entryId: string,
  options: { date?: Date; memo?: string | null; createdById?: string | null } = {},
): Promise<PostResult> {
  const entry = await tx.journalEntry.findUnique({
    where: { id: entryId },
    include: { lines: true, reversedBy: { select: { id: true, number: true } } },
  });
  if (!entry) throw AppError.notFound('Journal entry not found');
  if (entry.reversedBy) {
    return { id: entry.reversedBy.id, number: entry.reversedBy.number, skipped: true };
  }

  const accounts = await tx.account.findMany({
    where: { id: { in: entry.lines.map((line) => line.accountId) } },
    select: { id: true, code: true },
  });
  const codeOf = new Map(accounts.map((account) => [account.id, account.code]));

  const reversal = await postEntry(tx, {
    date: options.date ?? new Date(),
    memo: options.memo ?? `Reversal of ${entry.number}`,
    sourceType: 'REVERSAL',
    sourceId: entry.id,
    createdById: options.createdById ?? null,
    lines: entry.lines.map((line) => ({
      accountCode: codeOf.get(line.accountId)!,
      partyId: line.partyId,
      debit: Number(line.credit),
      credit: Number(line.debit),
      memo: `Reversal of ${entry.number}`,
    })),
  });

  if (!reversal.skipped) {
    await tx.journalEntry.update({
      where: { id: entry.id },
      data: { reversedByEntryId: reversal.id },
    });
  }

  return reversal;
}

/**
 * The account a payment method is posted to.
 *
 * A method that is not in the list cannot be posted to a cash or bank
 * account. It goes to `1600 Unapplied Payments` until the owner says which
 * account it belongs to.
 */
export function accountCodeForPaymentMethod(method: string | null | undefined): AccountCode {
  const code = method ? PAYMENT_METHOD_ACCOUNTS[method] : undefined;
  return (code as AccountCode) ?? ACCOUNT_CODES.UNAPPLIED_PAYMENTS;
}

/* -------------------------------------------------------------------------- */
/* Balances                                                                   */
/* -------------------------------------------------------------------------- */

/** The balance of one account, taken from its journal lines. */
export async function accountBalance(
  tx: LedgerDb,
  accountCode: string,
): Promise<{ debit: number; credit: number; balance: number }> {
  const account = await tx.account.findUnique({
    where: { code: accountCode },
    select: { id: true },
  });
  if (!account) return { debit: 0, credit: 0, balance: 0 };

  const totals = await tx.journalLine.aggregate({
    where: { accountId: account.id },
    _sum: { debit: true, credit: true },
  });

  const debit = Number(totals._sum.debit ?? 0);
  const credit = Number(totals._sum.credit ?? 0);
  return { debit, credit, balance: round2(debit - credit) };
}

/**
 * The balance of a customer or a supplier, taken from the party lines of the
 * control account.
 */
export async function partyBalance(
  tx: LedgerDb,
  accountCode: string,
  partyId: string,
): Promise<number> {
  const account = await tx.account.findUnique({
    where: { code: accountCode },
    select: { id: true },
  });
  if (!account) return 0;

  const totals = await tx.journalLine.aggregate({
    where: { accountId: account.id, partyId },
    _sum: { debit: true, credit: true },
  });

  return round2(Number(totals._sum.debit ?? 0) - Number(totals._sum.credit ?? 0));
}

/** The trial balance: every account with its debit, its credit and its balance. */
export async function trialBalance(tx: LedgerDb): Promise<{
  rows: {
    code: string;
    name: string;
    type: string;
    debit: number;
    credit: number;
    balance: number;
  }[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}> {
  const accounts = await tx.account.findMany({ orderBy: { code: 'asc' } });
  const lines = await tx.journalLine.groupBy({
    by: ['accountId'],
    _sum: { debit: true, credit: true },
  });

  const totals = new Map(lines.map((line) => [line.accountId, line._sum]));
  let totalDebit = 0;
  let totalCredit = 0;

  const rows = accounts.map((account) => {
    const sum = totals.get(account.id);
    const debit = round2(Number(sum?.debit ?? 0));
    const credit = round2(Number(sum?.credit ?? 0));
    totalDebit += debit;
    totalCredit += credit;
    return {
      code: account.code,
      name: account.name,
      type: account.type,
      debit,
      credit,
      balance: round2(debit - credit),
    };
  });

  return {
    rows,
    totalDebit: round2(totalDebit),
    totalCredit: round2(totalCredit),
    balanced: Math.abs(totalDebit - totalCredit) <= 0.001,
  };
}

/** The value of the stock of the shop, at the average cost of every product. */
export async function inventoryValue(tx: Tx): Promise<number> {
  const products = await tx.product.findMany({
    select: { stockQuantity: true, avgCost: true },
  });
  return round2(
    products.reduce((sum, product) => sum + product.stockQuantity * Number(product.avgCost), 0),
  );
}

/** Every journal entry with its lines, newest first. */
export async function listJournalEntries(options: {
  page: number;
  pageSize: number;
  sourceType?: string | null;
  accountCode?: string | null;
}): Promise<{
  items: {
    id: string;
    number: string;
    date: string;
    memo: string | null;
    sourceType: string;
    sourceId: string;
    reversedByEntryId: string | null;
    createdByName: string | null;
    createdAt: string;
    totalDebit: number;
    totalCredit: number;
    lines: {
      id: string;
      accountId: string;
      accountCode: string;
      accountName: string;
      partyId: string | null;
      partyName: string | null;
      debit: number;
      credit: number;
      memo: string | null;
    }[];
  }[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const where: Prisma.JournalEntryWhereInput = {};
  if (options.sourceType) where.sourceType = options.sourceType;
  if (options.accountCode) {
    where.lines = { some: { account: { code: options.accountCode } } };
  }

  const [total, entries] = await Promise.all([
    prisma.journalEntry.count({ where }),
    prisma.journalEntry.findMany({
      where,
      include: {
        createdBy: { select: { name: true } },
        lines: { include: { account: { select: { code: true, name: true } } } },
      },
      orderBy: [{ date: 'desc' }, { number: 'desc' }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  const partyNames = await partyNameMap();

  return {
    items: entries.map((entry) => ({
      id: entry.id,
      number: entry.number,
      date: entry.date.toISOString(),
      memo: entry.memo,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      reversedByEntryId: entry.reversedByEntryId,
      createdByName: entry.createdBy?.name ?? null,
      createdAt: entry.createdAt.toISOString(),
      totalDebit: round2(entry.lines.reduce((sum, line) => sum + Number(line.debit), 0)),
      totalCredit: round2(entry.lines.reduce((sum, line) => sum + Number(line.credit), 0)),
      lines: entry.lines.map((line) => ({
        id: line.id,
        accountId: line.accountId,
        accountCode: line.account.code,
        accountName: line.account.name,
        partyId: line.partyId,
        partyName: line.partyId ? (partyNames.get(line.partyId) ?? null) : null,
        debit: Number(line.debit),
        credit: Number(line.credit),
        memo: line.memo,
      })),
    })),
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

/** The names of the customers and the suppliers, by their id. */
async function partyNameMap(): Promise<Map<string, string>> {
  const [customers, suppliers] = await Promise.all([
    prisma.customer.findMany({ select: { id: true, name: true } }),
    prisma.supplier.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map<string, string>();
  for (const customer of customers) names.set(customer.id, customer.name);
  for (const supplier of suppliers) names.set(supplier.id, supplier.name);
  return names;
}
