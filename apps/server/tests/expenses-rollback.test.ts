/**
 * A failure in the book has to undo the whole expense.
 *
 * The entry of the expense is written in the same transaction as the expense
 * itself. When the book refuses the entry, no expense may stay behind.
 *
 * The book is broken on purpose here: the writing of the expense is replaced
 * by a function that throws.
 */
import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { prisma } from '../src/lib/prisma.js';
import * as posting from '../src/services/accounting-posting.service.js';
import { createExpense } from '../src/services/expenses.service.js';

// The real book is kept aside, so it can be put back at the end.
const realPosting = { ...posting };

mock.module('../src/services/accounting-posting.service.ts', () => ({
  ...realPosting,
  postExpense: () => {
    throw new Error('The book refused the entry');
  },
}));

async function reset(): Promise<void> {
  await prisma.journalLine.deleteMany({});
  await prisma.journalEntry.deleteMany({});
  await prisma.expense.deleteMany({});
  await prisma.account.deleteMany({});
}

beforeEach(reset);
afterAll(async () => {
  // The real book is put back for the other test files.
  mock.module('../src/services/accounting-posting.service.ts', () => realPosting);
  await reset();
});

describe('an expense the book refuses', () => {
  test('nothing of the expense stays behind', async () => {
    const promise = createExpense(
      {
        kind: 'EXPENSE',
        category: 'Refused',
        amount: 700,
        expenseDate: new Date('2027-01-05T00:00:00.000Z'),
        paymentMethod: 'CASH',
      },
      null,
    );

    await expect(promise).rejects.toThrow('The book refused the entry');

    // No expense and nothing in the book.
    expect(await prisma.expense.count()).toBe(0);
    expect(await prisma.journalEntry.count()).toBe(0);
    expect(await prisma.journalLine.count()).toBe(0);
  });
});
