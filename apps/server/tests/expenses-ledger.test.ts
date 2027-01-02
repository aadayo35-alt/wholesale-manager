/**
 * The expenses, the salaries and the rent in the book.
 *
 * Every expense is written to the book in the same transaction as the expense
 * itself. A cancelled expense is never deleted: it keeps its row and gets a new
 * entry that undoes the first one.
 *
 * Runs against the dedicated test database only.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { ACCOUNT_CODES } from '@wholesale/constants';
import { prisma } from '../src/lib/prisma.js';
import { createApp } from '../src/app.js';
import { invalidateAll } from '../src/lib/cache.js';
import { createExpense, cancelExpense, listExpenses } from '../src/services/expenses.service.js';
import { accountBalance, trialBalance } from '../src/services/accounting.service.js';

const PASSWORD = 'ExpensePass123!';

let server: Server | null = null;
let baseUrl = '';

interface ApiResponse<T> {
  status: number;
  body: T;
}

async function call<T = any>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body: body as T };
}

async function reset(): Promise<void> {
  await prisma.journalLine.deleteMany({});
  await prisma.journalEntry.deleteMany({});
  await prisma.expense.deleteMany({});
  await prisma.account.deleteMany({});
}

beforeEach(async () => {
  await reset();
  // The shop profile is cached in the process, and this file works without a
  // shop. The cache is dropped, so the other test files see their own shop.
  invalidateAll();
});
afterAll(async () => {
  await reset();
  invalidateAll();
  server?.close();
});

/** The lines of the entry that belongs to an expense. */
async function linesOfExpense(expenseId: string, kind: string): Promise<{
  code: string;
  debit: number;
  credit: number;
}[]> {
  const entry = await prisma.journalEntry.findFirst({
    where: { sourceType: kind, sourceId: `${kind}:${expenseId}` },
    include: { lines: { include: { account: { select: { code: true } } } } },
  });
  if (!entry) return [];
  return entry.lines.map((line) => ({
    code: line.account.code,
    debit: Number(line.debit),
    credit: Number(line.credit),
  }));
}

describe('an expense in the book', () => {
  test('the money is spent on the expense account and leaves the cash', async () => {
    const expense = await createExpense(
      {
        kind: 'EXPENSE',
        category: 'Electricity',
        amount: 500,
        expenseDate: new Date('2027-01-05T00:00:00.000Z'),
        note: 'December bill',
        paymentMethod: 'CASH',
      },
      null,
    );

    expect(expense.kind).toBe('EXPENSE');
    expect(expense.amount).toBe(500);
    expect(expense.status).toBe('ACTIVE');
    expect(expense.number).toMatch(/^EXP-\d{4}-0001$/);

    const lines = await linesOfExpense(expense.id, 'EXPENSE');
    expect(lines).toHaveLength(2);
    const expenseLine = lines.find((line) => line.code === ACCOUNT_CODES.EXPENSES);
    const cashLine = lines.find((line) => line.code === ACCOUNT_CODES.CASH);
    expect(expenseLine?.debit).toBe(500);
    expect(expenseLine?.credit).toBe(0);
    expect(cashLine?.credit).toBe(500);
    expect(cashLine?.debit).toBe(0);

    expect((await accountBalance(prisma, ACCOUNT_CODES.EXPENSES)).balance).toBe(500);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(-500);
    expect((await trialBalance(prisma)).balanced).toBe(true);

    // The drawings of the owner are not an expense and stay untouched.
    expect((await accountBalance(prisma, ACCOUNT_CODES.OWNER_DRAWINGS)).balance).toBe(0);
  });

  test('a salary is spent on the salary account', async () => {
    const expense = await createExpense(
      {
        kind: 'SALARY',
        category: 'Shop assistant',
        amount: 30000,
        expenseDate: new Date('2027-01-10T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );

    const lines = await linesOfExpense(expense.id, 'SALARY');
    expect(lines.find((line) => line.code === ACCOUNT_CODES.SALARIES)?.debit).toBe(30000);
    expect(lines.find((line) => line.code === ACCOUNT_CODES.CASH)?.credit).toBe(30000);
    expect((await accountBalance(prisma, ACCOUNT_CODES.SALARIES)).balance).toBe(30000);
    expect((await accountBalance(prisma, ACCOUNT_CODES.EXPENSES)).balance).toBe(0);
  });

  test('the rent is spent on the rent account', async () => {
    const expense = await createExpense(
      {
        kind: 'RENT',
        category: 'Shop rent',
        amount: 25000,
        expenseDate: new Date('2027-01-01T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );

    const lines = await linesOfExpense(expense.id, 'RENT');
    expect(lines.find((line) => line.code === ACCOUNT_CODES.RENT)?.debit).toBe(25000);
    expect(lines.find((line) => line.code === ACCOUNT_CODES.CASH)?.credit).toBe(25000);
    expect((await accountBalance(prisma, ACCOUNT_CODES.RENT)).balance).toBe(25000);
  });

  test('every way of paying leaves the right account', async () => {
    const ways: { method: 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA' | 'JAZZCASH'; code: string }[] = [
      { method: 'CASH', code: ACCOUNT_CODES.CASH },
      { method: 'BANK_TRANSFER', code: ACCOUNT_CODES.BANK },
      { method: 'EASYPAISA', code: ACCOUNT_CODES.EASYPAISA },
      { method: 'JAZZCASH', code: ACCOUNT_CODES.JAZZCASH },
    ];

    for (const way of ways) {
      const expense = await createExpense(
        {
          kind: 'EXPENSE',
          category: `Paid by ${way.method}`,
          amount: 100,
          expenseDate: new Date('2027-02-01T00:00:00.000Z'),
          paymentMethod: way.method,
        },
        null,
      );

      const lines = await linesOfExpense(expense.id, 'EXPENSE');
      expect(lines.find((line) => line.code === way.code)?.credit).toBe(100);
      expect(lines.find((line) => line.code === ACCOUNT_CODES.EXPENSES)?.debit).toBe(100);
    }

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('an amount of zero or less is refused', async () => {
    for (const amount of [0, -100]) {
      await expect(
        createExpense(
          {
            kind: 'EXPENSE',
            category: 'Nothing',
            amount,
            expenseDate: new Date('2027-01-05T00:00:00.000Z'),
            paymentMethod: 'CASH',
          },
          null,
        ),
      ).rejects.toThrow('Amount must be greater than zero');
    }

    expect(await prisma.expense.count()).toBe(0);
    expect(await prisma.journalEntry.count()).toBe(0);
  });

  test('the entry carries the day the money was spent', async () => {
    const expenseDate = new Date('2027-03-09T00:00:00.000Z');
    const expense = await createExpense(
      {
        kind: 'EXPENSE',
        category: 'Diesel',
        amount: 900,
        expenseDate,
        paymentMethod: 'CASH',
      },
      null,
    );

    const entry = await prisma.journalEntry.findFirst({
      where: { sourceType: 'EXPENSE', sourceId: `EXPENSE:${expense.id}` },
    });
    expect(entry).not.toBeNull();
    expect(entry?.date.toISOString()).toBe(expenseDate.toISOString());
  });

  test('the expenses are listed newest first', async () => {
    await createExpense(
      {
        kind: 'EXPENSE',
        category: 'First',
        amount: 10,
        expenseDate: new Date('2027-01-01T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );
    await createExpense(
      {
        kind: 'RENT',
        category: 'Second',
        amount: 20,
        expenseDate: new Date('2027-04-01T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );

    const all = await listExpenses({ page: 1, pageSize: 25 });
    expect(all.total).toBe(2);
    expect(all.items[0]?.category).toBe('Second');

    const onlyRent = await listExpenses({ page: 1, pageSize: 25, kind: 'RENT' });
    expect(onlyRent.total).toBe(1);
    expect(onlyRent.items[0]?.kind).toBe('RENT');
  });
});

describe('a cancelled expense', () => {
  test('the book is undone and nothing is deleted', async () => {
    const expense = await createExpense(
      {
        kind: 'EXPENSE',
        category: 'Wrong entry',
        amount: 400,
        expenseDate: new Date('2027-01-08T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );

    const cancelled = await cancelExpense(expense.id, 'Written twice', null);
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.cancelReason).toBe('Written twice');
    expect(cancelled.cancelledAt).not.toBeNull();

    // The row of the expense is still there.
    const row = await prisma.expense.findUnique({ where: { id: expense.id } });
    expect(row).not.toBeNull();
    expect(row?.status).toBe('CANCELLED');

    // The first entry is undone by a second one.
    const entries = await prisma.journalEntry.findMany({
      include: { reversedBy: { select: { id: true } } },
    });
    expect(entries.length).toBe(2);
    const original = entries.find((entry) => entry.sourceType === 'EXPENSE');
    const reversal = entries.find((entry) => entry.sourceType === 'REVERSAL');
    expect(original?.reversedBy?.id).toBe(reversal?.id);

    // The money is back where it was.
    expect((await accountBalance(prisma, ACCOUNT_CODES.EXPENSES)).balance).toBe(0);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('cancelling twice is refused', async () => {
    const expense = await createExpense(
      {
        kind: 'EXPENSE',
        category: 'Only once',
        amount: 100,
        expenseDate: new Date('2027-01-08T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );

    await cancelExpense(expense.id, null, null);

    await expect(cancelExpense(expense.id, null, null)).rejects.toThrow('already cancelled');
    expect(await prisma.journalEntry.count()).toBe(2);
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('the roles of the shop', () => {
  async function tokenOf(role: string): Promise<string> {
    const email = `expense-${role.toLowerCase()}-${randomUUID().slice(0, 8)}@wholesale.test`;
    await prisma.user.create({
      data: {
        name: `Expense ${role}`,
        email,
        passwordHash: await bcrypt.hash(PASSWORD, 12),
        role,
      },
    });

    const login = await call<{ data: { token: string } }>('/auth/login', {
      method: 'POST',
      body: { email, password: PASSWORD },
    });
    expect(login.status).toBe(200);
    return login.body.data.token;
  }

  beforeEach(async () => {
    server = createServer(createApp());
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;
  });

  afterAll(async () => {
    server?.close();
    server = null;
  });

  test('the owner and the manager may write an expense', async () => {
    for (const role of ['OWNER', 'MANAGER']) {
      const token = await tokenOf(role);
      const response = await call<{ data: { id: string; status: string } }>('/expenses', {
        method: 'POST',
        token,
        body: {
          kind: 'EXPENSE',
          category: 'Fuel',
          amount: 1500,
          expenseDate: '2027-01-11T00:00:00.000Z',
          paymentMethod: 'CASH',
        },
      });
      expect(response.status).toBe(201);
      expect(response.body.data.status).toBe('ACTIVE');
    }
  });

  test('the cashier and the stock manager may not', async () => {
    for (const role of ['CASHIER', 'STOCK_MANAGER']) {
      const token = await tokenOf(role);
      const response = await call('/expenses', {
        method: 'POST',
        token,
        body: {
          kind: 'EXPENSE',
          category: 'Fuel',
          amount: 1500,
          expenseDate: '2027-01-11T00:00:00.000Z',
          paymentMethod: 'CASH',
        },
      });
      expect(response.status).toBe(403);
    }

    expect(await prisma.expense.count()).toBe(0);
  });

  test('a cashier may not cancel an expense', async () => {
    const ownerToken = await tokenOf('OWNER');
    const created = await call<{ data: { id: string } }>('/expenses', {
      method: 'POST',
      token: ownerToken,
      body: {
        kind: 'RENT',
        category: 'Shop rent',
        amount: 25000,
        expenseDate: '2027-01-01T00:00:00.000Z',
        paymentMethod: 'CASH',
      },
    });
    expect(created.status).toBe(201);

    const cashierToken = await tokenOf('CASHIER');
    const response = await call(`/expenses/${created.body.data.id}/cancel`, {
      method: 'POST',
      token: cashierToken,
      body: { reason: 'not mine' },
    });
    expect(response.status).toBe(403);

    const still = await prisma.expense.findUnique({ where: { id: created.body.data.id } });
    expect(still?.status).toBe('ACTIVE');
  });

  test('the cashier may not read the expenses', async () => {
    const ownerToken = await tokenOf('OWNER');
    const created = await call('/expenses', {
      method: 'POST',
      token: ownerToken,
      body: {
        kind: 'SALARY',
        category: 'Shop assistant',
        amount: 30000,
        expenseDate: '2027-01-01T00:00:00.000Z',
        paymentMethod: 'CASH',
      },
    });
    expect(created.status).toBe(201);

    // The owner sees the expenses.
    const forOwner = await call('/expenses', { token: ownerToken });
    expect(forOwner.status).toBe(200);
    expect(forOwner.body.data.total).toBe(1);

    // The cashier and the stock manager see nothing at all.
    for (const role of ['CASHIER', 'STOCK_MANAGER']) {
      const token = await tokenOf(role);
      const response = await call('/expenses', { token });
      expect(response.status).toBe(403);
      expect(response.body.data).toBeUndefined();
    }
  });
});
