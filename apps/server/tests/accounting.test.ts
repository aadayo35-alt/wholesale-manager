/**
 * Tests for the general ledger and for the backfill.
 *
 * The tests run against the dedicated test database, so the books of the
 * installation are never touched.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/lib/prisma.js';
import { AppError } from '../src/lib/errors.js';
import {
  CHART_OF_ACCOUNTS,
  accountCodeForPaymentMethod,
  ensureChartOfAccounts,
  postEntry,
  reverseEntry,
  trialBalance,
} from '../src/services/accounting.service.js';
import { costOfPiece, runBackfill } from '../src/services/accounting-backfill.service.js';

/** Empties the tables the ledger uses, so every test starts from nothing. */
async function resetLedger(): Promise<void> {
  await prisma.journalLine.deleteMany({});
  await prisma.journalEntry.deleteMany({});
  await prisma.account.deleteMany({});
}

async function resetShopData(): Promise<void> {
  await prisma.saleReturnItem.deleteMany({});
  await prisma.saleReturn.deleteMany({});
  await prisma.purchaseReturnItem.deleteMany({});
  await prisma.purchaseReturn.deleteMany({});
  await prisma.paymentAllocation.deleteMany({});
  await prisma.payment.deleteMany({});
  await prisma.stockAdjustment.deleteMany({});
  await prisma.saleItem.deleteMany({});
  await prisma.purchaseItem.deleteMany({});
  await prisma.sale.deleteMany({});
  await prisma.purchase.deleteMany({});
  await prisma.stockMovement.deleteMany({});
  await prisma.product.deleteMany({});
  await prisma.customer.deleteMany({});
  await prisma.supplier.deleteMany({});
}

/** The shop of the test: two products, one customer and one supplier. */
interface Shop {
  productA: string;
  productB: string;
  customer: string;
  supplier: string;
  sale: string;
  purchase: string;
}

async function buildShop(): Promise<Shop> {
  const suffix = randomUUID().slice(0, 6);

  const productA = await prisma.product.create({
    data: {
      sku: `ACC-A-${suffix}`,
      name: 'Ledger product A',
      avgCost: 100,
      purchasePrice: 100,
      salePrice: 150,
      stockQuantity: 10,
    },
  });

  const productB = await prisma.product.create({
    data: {
      sku: `ACC-B-${suffix}`,
      name: 'Ledger product B',
      avgCost: 200,
      purchasePrice: 200,
      salePrice: 300,
      stockQuantity: 5,
    },
  });

  const customer = await prisma.customer.create({
    data: { code: `C-${suffix}`, name: 'Ledger customer', openingBalance: 0, balance: 200 },
  });

  const supplier = await prisma.supplier.create({
    data: { code: `S-${suffix}`, name: 'Ledger supplier', openingBalance: 0, balance: 600 },
  });

  // A sale of two pieces of A at 150, of which 100 was paid.
  const sale = await prisma.sale.create({
    data: {
      invoiceNumber: `ACC-INV-${suffix}`,
      customerId: customer.id,
      status: 'COMPLETED',
      paymentStatus: 'PARTIAL',
      subtotal: 300,
      taxAmount: 0,
      total: 300,
      paidAmount: 100,
      creditedAmount: 0,
      balance: 200,
      items: {
        create: {
          productId: productA.id,
          quantity: 2,
          pieceQuantity: 2,
          unitLabel: 'PIECE',
          unitPrice: 150,
          taxRate: 0,
          total: 300,
          unitCost: 100,
        },
      },
    },
  });

  // A purchase of five pieces of B at 200, of which 400 was paid.
  const purchase = await prisma.purchase.create({
    data: {
      referenceNumber: `ACC-POM-${suffix}`,
      supplierId: supplier.id,
      status: 'COMPLETED',
      paymentStatus: 'PARTIAL',
      subtotal: 1000,
      total: 1000,
      paidAmount: 400,
      creditedAmount: 0,
      balance: 600,
      items: {
        create: {
          productId: productB.id,
          quantity: 5,
          pieceQuantity: 5,
          unitLabel: 'PIECE',
          unitCost: 200,
          total: 1000,
        },
      },
    },
  });

  const paymentIn = await prisma.payment.create({
    data: {
      number: `ACC-PAY-IN-${suffix}`,
      direction: 'RECEIVE',
      customerId: customer.id,
      saleId: sale.id,
      amount: 100,
      allocatedAmount: 100,
      method: 'CASH',
      paidAt: new Date(),
    },
  });

  await prisma.paymentAllocation.create({
    data: { paymentId: paymentIn.id, saleId: sale.id, amount: 100 },
  });

  const paymentOut = await prisma.payment.create({
    data: {
      number: `ACC-PAY-OUT-${suffix}`,
      direction: 'PAY',
      supplierId: supplier.id,
      purchaseId: purchase.id,
      amount: 400,
      allocatedAmount: 400,
      method: 'CASH',
      paidAt: new Date(),
    },
  });

  await prisma.paymentAllocation.create({
    data: { paymentId: paymentOut.id, purchaseId: purchase.id, amount: 400 },
  });

  return {
    productA: productA.id,
    productB: productB.id,
    customer: customer.id,
    supplier: supplier.id,
    sale: sale.id,
    purchase: purchase.id,
  };
}

beforeAll(async () => {
  await resetLedger();
  await resetShopData();
});

afterAll(async () => {
  await resetLedger();
  await resetShopData();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetLedger();
});

describe('the chart of accounts', () => {
  test('every account of the chart is written to the book', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const accounts = await prisma.account.findMany();
    expect(accounts.length).toBe(CHART_OF_ACCOUNTS.length);
    expect(accounts.map((account) => account.code).sort()).toEqual(
      CHART_OF_ACCOUNTS.map((account) => account.code).sort(),
    );
  });

  test('the chart is written again without changing anything', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const accounts = await prisma.account.count();
    expect(accounts).toBe(CHART_OF_ACCOUNTS.length);
  });

  test('a payment method has one account', () => {
    expect(accountCodeForPaymentMethod('CASH')).toBe('1000');
    expect(accountCodeForPaymentMethod('EASYPAISA')).toBe('1020');
    expect(accountCodeForPaymentMethod('JAZZCASH')).toBe('1030');
    expect(accountCodeForPaymentMethod('CARD')).toBe('1010');
    expect(accountCodeForPaymentMethod('SOMETHING NEW')).toBe('1600');
  });
});

describe('writing an entry', () => {
  test('an entry that does not balance is refused', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const promise = prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'unbalanced',
        lines: [
          { accountCode: '1000', debit: 100 },
          { accountCode: '4000', credit: 90 },
        ],
      }),
    );

    await expect(promise).rejects.toBeInstanceOf(AppError);
  });

  test('an entry with one line is refused', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const promise = prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'one-line',
        lines: [{ accountCode: '1000', debit: 100 }],
      }),
    );

    await expect(promise).rejects.toBeInstanceOf(AppError);
  });

  test('an account that is not in the book is refused', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const promise = prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'unknown-account',
        lines: [
          { accountCode: '1000', debit: 100 },
          { accountCode: '9999', credit: 100 },
        ],
      }),
    );

    await expect(promise).rejects.toBeInstanceOf(AppError);
  });

  test('the same source is written only once', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const first = await prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'twice',
        lines: [
          { accountCode: '1000', debit: 100 },
          { accountCode: '4000', credit: 100 },
        ],
      }),
    );
    const second = await prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'twice',
        lines: [
          { accountCode: '1000', debit: 100 },
          { accountCode: '4000', credit: 100 },
        ],
      }),
    );

    expect(first.skipped).toBe(false);
    expect(second.skipped).toBe(true);
    expect(second.id).toBe(first.id);
    expect(await prisma.journalEntry.count()).toBe(1);
  });

  test('an entry is undone by a reversing entry, never deleted', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));

    const entry = await prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'to-reverse',
        lines: [
          { accountCode: '1100', debit: 500 },
          { accountCode: '4000', credit: 500 },
        ],
      }),
    );

    const reversal = await prisma.$transaction((tx) => reverseEntry(tx, entry.id));
    expect(reversal.skipped).toBe(false);

    const original = await prisma.journalEntry.findUnique({
      where: { id: entry.id },
      include: { lines: true },
    });
    expect(original?.reversedByEntryId).toBe(reversal.id);

    const reversedLines = await prisma.journalLine.findMany({
      where: { entryId: reversal.id },
    });
    // The debit of the original entry becomes a credit in the reversal.
    const credit = reversedLines.find((line) => Number(line.credit) > 0);
    expect(Number(credit?.credit)).toBe(500);
    expect(Number(credit?.debit)).toBe(0);

    // The second reversal does nothing.
    const again = await prisma.$transaction((tx) => reverseEntry(tx, entry.id));
    expect(again.skipped).toBe(true);
    expect(await prisma.journalEntry.count()).toBe(2);
  });
});

describe('the trial balance', () => {
  test('the debits and the credits are the same', async () => {
    await prisma.$transaction((tx) => ensureChartOfAccounts(tx));
    await prisma.$transaction((tx) =>
      postEntry(tx, {
        sourceType: 'SALE',
        sourceId: 'trial',
        lines: [
          { accountCode: '1100', debit: 500 },
          { accountCode: '4000', credit: 500 },
        ],
      }),
    );

    const report = await trialBalance(prisma);
    expect(report.balanced).toBe(true);
    expect(report.totalDebit).toBe(500);
    expect(report.totalCredit).toBe(500);
  });
});

describe('the backfill', () => {
  test('the records of the shop are written and the proof passes', async () => {
    await resetShopData();
    const shop = await buildShop();

    const result = await runBackfill();

    expect(result.ok).toBe(true);
    expect(result.proof.every((row) => row.ok)).toBe(true);
    expect(result.totals.debit).toBe(result.totals.credit);

    // The sale of 300 with 100 paid leaves 200 on the khata of the customer.
    const customer = await prisma.customer.findUnique({ where: { id: shop.customer } });
    const receivable = await prisma.account.findUnique({ where: { code: '1100' } });
    const receivableOfCustomer = await prisma.journalLine.aggregate({
      where: { accountId: receivable!.id, partyId: shop.customer },
      _sum: { debit: true, credit: true },
    });
    expect(Number(receivableOfCustomer._sum.debit ?? 0) - Number(receivableOfCustomer._sum.credit ?? 0)).toBe(
      Number(customer?.balance),
    );

    // The stock on the shelf is worth exactly what the inventory account holds.
    const inventory = await prisma.account.findUnique({ where: { code: '1300' } });
    const inventoryTotal = await prisma.journalLine.aggregate({
      where: { accountId: inventory!.id },
      _sum: { debit: true, credit: true },
    });
    const stockValue = await prisma.product.findMany({
      select: { stockQuantity: true, avgCost: true },
    });
    const expected = stockValue.reduce(
      (sum, product) => sum + product.stockQuantity * Number(product.avgCost),
      0,
    );
    expect(Number(inventoryTotal._sum.debit ?? 0) - Number(inventoryTotal._sum.credit ?? 0)).toBe(
      expected,
    );
  });

  test('the run can be done twice without writing anything twice', async () => {
    await resetShopData();
    await buildShop();

    const first = await runBackfill();
    const second = await runBackfill();

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(second.written).toBe(0);
    expect(second.skipped).toBe(first.written);

    const entries = await prisma.journalEntry.count();
    expect(entries).toBe(first.written);
  });
});

describe('the cost of a piece', () => {
  test('the recorded cost is used when there is one', () => {
    expect(costOfPiece(3, 40, 90)).toBe(120);
  });

  test('the average cost is used when the record has none', () => {
    expect(costOfPiece(3, 0, 90)).toBe(270);
  });
});
