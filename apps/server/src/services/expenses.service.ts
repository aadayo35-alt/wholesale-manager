/**
 * The expenses of the shop.
 *
 * An expense is money the shop spent: an expense of the shop, a salary that
 * was paid or the rent. Every expense is written to the book in the same
 * transaction as the expense itself, so the expense and the ledger always
 * agree.
 *
 * An expense is never deleted. A cancelled expense keeps its row and gets a
 * new entry in the book that undoes the first one, the same way a cancelled
 * invoice is treated.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { ensureChartOfAccounts, round2 } from './accounting.service.js';
import { postExpense, reverseSource } from './accounting-posting.service.js';
import {
  EXPENSE_KIND_ACCOUNTS,
  EXPENSE_PAYMENT_METHODS,
  type ExpenseKind,
  type ExpensePaymentMethod,
} from '@wholesale/constants';
import type { Expense } from '@wholesale/types';

export interface CreateExpenseInput {
  kind: ExpenseKind;
  category: string;
  amount: number;
  /** The day the money was spent. */
  expenseDate: Date;
  note?: string | null;
  paymentMethod: ExpensePaymentMethod;
}

/** The next number of an expense, for example "EXP-2027-0001". */
async function nextExpenseNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `EXP-${year}-`;
  const last = await prisma.expense.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: 'desc' },
    select: { number: true },
  });

  const lastSequence = last ? Number.parseInt(last.number.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSequence + 1).padStart(4, '0')}`;
}

/** The account of the book the money of a kind of expense is spent on. */
function accountCodeOfKind(kind: ExpenseKind): string {
  const code = EXPENSE_KIND_ACCOUNTS[kind];
  if (!code) throw AppError.badRequest(`Unknown kind of expense: ${kind}`);
  return code;
}

/** The account of the book the money leaves from. */

function mapExpense(expense: {
  id: string;
  number: string;
  kind: string;
  category: string;
  amount: unknown;
  expenseDate: Date;
  note: string | null;
  paymentMethod: string;
  accountCode: string;
  status: string;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdAt: Date;
}): Expense {
  return {
    id: expense.id,
    number: expense.number,
    kind: expense.kind as ExpenseKind,
    category: expense.category,
    amount: Number(expense.amount),
    expenseDate: expense.expenseDate.toISOString(),
    note: expense.note,
    paymentMethod: expense.paymentMethod as ExpensePaymentMethod,
    accountCode: expense.accountCode,
    status: expense.status,
    cancelledAt: expense.cancelledAt ? expense.cancelledAt.toISOString() : null,
    cancelReason: expense.cancelReason,
    createdAt: expense.createdAt.toISOString(),
  };
}

/** The expenses of the shop, newest first. */
export async function listExpenses(options: {
  page: number;
  pageSize: number;
  search?: string;
  kind?: ExpenseKind;
  from?: Date;
  to?: Date;
}): Promise<{
  items: Expense[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const where = {
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.from || options.to
      ? {
          expenseDate: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.to ? { lte: options.to } : {}),
          },
        }
      : {}),
    ...(options.search
      ? {
          OR: [
            { number: { contains: options.search, mode: 'insensitive' as const } },
            { category: { contains: options.search, mode: 'insensitive' as const } },
            { note: { contains: options.search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const [total, expenses] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  return {
    items: expenses.map(mapExpense),
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

/**
 * Writes an expense and the entry of the book that belongs to it.
 *
 * The expense and its entry are written in one transaction. When the entry
 * cannot be written, the expense is not written either: the shop never has an
 * expense that is not in the book.
 */
export async function createExpense(
  input: CreateExpenseInput,
  userId: string | null,
): Promise<Expense> {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw AppError.badRequest('Amount must be greater than zero');
  }
  if (!EXPENSE_PAYMENT_METHODS.includes(input.paymentMethod)) {
    throw AppError.badRequest(`Cannot pay an expense by ${input.paymentMethod}`);
  }

  const category = input.category.trim();
  if (!category) throw AppError.badRequest('Enter a category');

  const accountCode = accountCodeOfKind(input.kind);
  const number = await nextExpenseNumber();

  const expense = await prisma.$transaction(async (tx) => {
    // The book of the shop is written in the same transaction as the
    // expense, so the expense and the ledger always agree.
    await ensureChartOfAccounts(tx);

    const row = await tx.expense.create({
      data: {
        number,
        kind: input.kind,
        category,
        amount,
        expenseDate: input.expenseDate,
        note: input.note ?? null,
        paymentMethod: input.paymentMethod,
        accountCode,
        status: 'ACTIVE',
        userId,
      },
    });

    // The money is spent on the account of the kind and it leaves the account
    // it was paid from.
    await postExpense(tx, {
      id: row.id,
      number: row.number,
      kind: row.kind,
      category: row.category,
      amount: Number(row.amount),
      date: row.expenseDate,
      accountCode,
      paymentMethod: row.paymentMethod,
    });

    return row;
  });

  broadcast(events.EXPENSE_CREATED, { id: expense.id, number: expense.number });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'expense' });

  return mapExpense(expense);
}

/**
 * Cancels an expense.
 *
 * Nothing is deleted. The expense is marked as cancelled and a new entry is
 * written in the book that undoes the entry of the expense, so the money
 * trail of the shop stays complete.
 */
export async function cancelExpense(
  expenseId: string,
  reason: string | null,
  userId: string | null,
): Promise<Expense> {
  const existing = await prisma.expense.findUnique({ where: { id: expenseId } });
  if (!existing) throw AppError.notFound('Expense not found');
  if (existing.status === 'CANCELLED') {
    throw AppError.conflict(`Expense ${existing.number} is already cancelled`);
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    // The entry of the expense is undone in the same transaction as the
    // cancellation, so the expense and the ledger always agree.
    await reverseSource(tx, existing.kind, `${existing.kind}:${existing.id}`, `Cancel of ${existing.number}`);

    return tx.expense.update({
      where: { id: expenseId },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: reason ?? null,
      },
    });
  });

  broadcast(events.EXPENSE_CREATED, { id: cancelled.id, number: cancelled.number });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'expense' });

  void userId;
  return mapExpense(cancelled);
}
