/**
 * Tests for the book of a purchase, a return and a correction of the stock.
 *
 * Every business record of the shop has to reach the general ledger in the
 * same transaction as the record itself:
 *
 *  - a purchase brings the goods in and makes the shop owe the supplier,
 *  - the money that is paid with the purchase leaves the cash and settles
 *    what the shop owes the supplier,
 *  - a sale return puts the goods back into the stock and credits the
 *    customer with what they were charged,
 *  - a purchase return takes the goods out of the stock and takes the money
 *    off the account of the supplier,
 *  - a correction of the stock is a loss of goods or worth what it cost.
 *
 * The tests run against the dedicated test database, so the books of the
 * installation are never touched.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_CODES } from '@wholesale/constants';
import { prisma } from '../src/lib/prisma.js';
import { createPurchase } from '../src/services/purchases.service.js';
import { createSale } from '../src/services/sales.service.js';
import { createPurchaseReturn, createSaleReturn } from '../src/services/returns.service.js';
import { createStockAdjustment } from '../src/services/adjustments.service.js';
import { runBackfill } from '../src/services/accounting-backfill.service.js';
import {
  accountBalance,
  partyBalance,
  trialBalance,
} from '../src/services/accounting.service.js';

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

/** The shop of the test: one product, one customer and one supplier. */
async function buildShop(): Promise<{
  productId: string;
  customerId: string;
  supplierId: string;
}> {
  const suffix = randomUUID().slice(0, 6);

  const product = await prisma.product.create({
    data: {
      sku: `PRA-${suffix}`,
      name: 'Purchase product',
      avgCost: 100,
      purchasePrice: 120,
      salePrice: 150,
      stockQuantity: 10,
    },
  });

  const customer = await prisma.customer.create({
    data: { code: `C-${suffix}`, name: 'Purchase customer', openingBalance: 0, balance: 0 },
  });

  const supplier = await prisma.supplier.create({
    data: { code: `S-${suffix}`, name: 'Purchase supplier', openingBalance: 0, balance: 0 },
  });

  return { productId: product.id, customerId: customer.id, supplierId: supplier.id };
}

beforeAll(async () => {
  await resetLedger();
  await resetShopData();
});

afterAll(async () => {
  await resetLedger();
  await resetShopData();
});

beforeEach(async () => {
  await resetLedger();
  await resetShopData();
});

describe('a purchase in the book', () => {
  test('the goods come in and the supplier is credited with the bill', async () => {
    const { productId, supplierId } = await buildShop();

    const purchase = await createPurchase(
      {
        supplierId,
        paidAmount: 0,
        items: [{ productId, quantity: 5, unitCost: 100 }],
      },
      null,
    );

    // The stock is worth what the bill says.
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(500);

    // The shop owes the supplier the bill.
    expect(await partyBalance(prisma, ACCOUNT_CODES.SUPPLIER_PAYABLES, supplierId)).toBe(-500);

    const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
    expect(Number(supplier?.balance)).toBe(500);

    // The entry belongs to the purchase.
    const entry = await prisma.journalEntry.findUnique({
      where: {
        sourceType_sourceId: {
          sourceType: 'PURCHASE',
          sourceId: `PURCHASE:${purchase.id}`,
        },
      },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    expect(entry).not.toBeNull();

    const inventory = entry?.lines.find((line) => line.account.code === ACCOUNT_CODES.INVENTORY);
    expect(Number(inventory?.debit)).toBe(500);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('the money paid with the purchase leaves the cash and settles the supplier', async () => {
    const { productId, supplierId } = await buildShop();

    await createPurchase(
      {
        supplierId,
        paidAmount: 200,
        items: [{ productId, quantity: 5, unitCost: 100 }],
      },
      null,
    );

    // The cash of the shop is smaller.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(-200);

    // The supplier is owed the rest of the bill only.
    expect(await partyBalance(prisma, ACCOUNT_CODES.SUPPLIER_PAYABLES, supplierId)).toBe(-300);

    // The entry of the payment belongs to the payment.
    const payment = await prisma.payment.findFirst({ where: { purchaseId: null } });
    expect(payment).toBeNull();

    const paymentEntry = await prisma.journalEntry.findFirst({
      where: { sourceType: 'PAYMENT' },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    expect(paymentEntry).not.toBeNull();

    const cash = paymentEntry?.lines.find((line) => line.account.code === ACCOUNT_CODES.CASH);
    expect(Number(cash?.credit)).toBe(200);

    const payables = paymentEntry?.lines.find(
      (line) => line.account.code === ACCOUNT_CODES.SUPPLIER_PAYABLES,
    );
    expect(Number(payables?.debit)).toBe(200);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('a sale return in the book', () => {
  test('the goods come back and the customer is credited with what they paid', async () => {
    const { productId, customerId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 0,
        items: [{ productId, quantity: 2, unitPrice: 150, discount: 0 }],
      },
      null,
    );

    await createSaleReturn(
      {
        saleId: sale.id,
        customerId,
        items: [{ productId, quantity: 1, unitPrice: 150 }],
      },
      null,
    );

    // Two pieces left the stock at 100 each, one piece came back at 100.
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(-100);

    // The customer is credited with what they were charged.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(150);

    // The return is a loss of revenue.
    expect((await accountBalance(prisma, ACCOUNT_CODES.SALES_RETURNS)).balance).toBe(150);

    // The goods that came back cost what they cost: 200 out, 100 back.
    expect((await accountBalance(prisma, ACCOUNT_CODES.COST_OF_GOODS_SOLD)).balance).toBe(100);

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.balance)).toBe(150);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('a purchase return in the book', () => {
  test('the goods go back and the supplier is credited less', async () => {
    const { productId, supplierId } = await buildShop();

    const purchase = await createPurchase(
      {
        supplierId,
        paidAmount: 0,
        items: [{ productId, quantity: 5, unitCost: 100 }],
      },
      null,
    );

    await createPurchaseReturn(
      {
        purchaseId: purchase.id,
        supplierId,
        items: [{ productId, quantity: 2, unitCost: 100 }],
      },
      null,
    );

    // The stock is worth less.
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(300);

    // The shop owes the supplier less: the payable is smaller.
    expect(await partyBalance(prisma, ACCOUNT_CODES.SUPPLIER_PAYABLES, supplierId)).toBe(-300);

    const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
    expect(Number(supplier?.balance)).toBe(300);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('a correction of the stock in the book', () => {
  test('goods that are added are worth what they cost', async () => {
    const { productId } = await buildShop();

    await createStockAdjustment(
      {
        productId,
        type: 'ADD',
        quantity: 5,
        reason: 'OPENING_STOCK',
        unitCost: 80,
      },
      null,
    );

    // The stock is worth the cost that was given.
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(400);

    // The goods that come in without a purchase are an opening balance.
    expect((await accountBalance(prisma, ACCOUNT_CODES.OPENING_BALANCE_EQUITY)).balance).toBe(-400);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('goods that are written off are a loss of the shop', async () => {
    const { productId } = await buildShop();

    await createStockAdjustment(
      {
        productId,
        type: 'SUBTRACT',
        quantity: 4,
        reason: 'DAMAGE',
      },
      null,
    );

    // The stock is worth less: the average cost of the stock was 100.
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(-400);

    // The loss is an expense of the shop.
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY_LOSS)).balance).toBe(400);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('a recount that changes nothing writes nothing', async () => {
    const { productId } = await buildShop();

    await createStockAdjustment(
      {
        productId,
        type: 'SET',
        quantity: 10,
        reason: 'RECOUNT',
      },
      null,
    );

    expect(await prisma.journalEntry.count()).toBe(0);
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('the backfill after the live postings', () => {
  test('the same books are written once and the proof passes', async () => {
    const { productId, customerId, supplierId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 0,
        items: [{ productId, quantity: 1, unitPrice: 150, discount: 0 }],
      },
      null,
    );

    const purchase = await createPurchase(
      {
        supplierId,
        paidAmount: 100,
        items: [{ productId, quantity: 5, unitCost: 100 }],
      },
      null,
    );

    await createSaleReturn(
      {
        saleId: sale.id,
        customerId,
        items: [{ productId, quantity: 1, unitPrice: 150 }],
      },
      null,
    );

    await createPurchaseReturn(
      {
        purchaseId: purchase.id,
        supplierId,
        items: [{ productId, quantity: 1, unitCost: 100 }],
      },
      null,
    );

    await createStockAdjustment(
      {
        productId,
        type: 'ADD',
        quantity: 3,
        reason: 'OTHER',
        unitCost: 60,
      },
      null,
    );

    const before = await prisma.journalEntry.count();
    const beforeLive = await prisma.journalEntry.count({
      where: {
        sourceType: {
          in: ['SALE', 'PURCHASE', 'PAYMENT', 'SALE_RETURN', 'PURCHASE_RETURN', 'ADJUSTMENT'],
        },
      },
    });

    const result = await runBackfill();

    expect(result.ok).toBe(true);
    expect(result.proof.every((row) => row.ok)).toBe(true);
    expect(result.totals.debit).toBe(result.totals.credit);

    // Nothing is written twice: every record of the shop keeps its one entry.
    const afterLive = await prisma.journalEntry.count({
      where: {
        sourceType: {
          in: ['SALE', 'PURCHASE', 'PAYMENT', 'SALE_RETURN', 'PURCHASE_RETURN', 'ADJUSTMENT'],
        },
      },
    });
    expect(afterLive).toBe(beforeLive);

    // The backfill only adds what was missing: the stock the shop had before
    // the first purchase of the book.
    expect(await prisma.journalEntry.count()).toBeGreaterThanOrEqual(before);

    // And the book still balances.
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});
