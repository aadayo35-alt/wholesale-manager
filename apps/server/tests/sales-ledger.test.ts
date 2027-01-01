/**
 * Tests for the book of a sale.
 *
 * A sale has to reach the general ledger in the same transaction as the
 * invoice: the entry of the sale, the entry of the money received at the
 * counter, the advance of the customer that is used on an old invoice and
 * the undoing of all of it when the invoice is cancelled.
 *
 * The tests run against the dedicated test database, so the books of the
 * installation are never touched.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_CODES } from '@wholesale/constants';
import { prisma } from '../src/lib/prisma.js';
import { createSale } from '../src/services/sales.service.js';
import { cancelSale } from '../src/services/cancellation.service.js';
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

/** The shop of the test: one product and one customer. */
async function buildShop(): Promise<{ productId: string; customerId: string }> {
  const suffix = randomUUID().slice(0, 6);

  const product = await prisma.product.create({
    data: {
      sku: `LED-${suffix}`,
      name: 'Ledger product',
      avgCost: 100,
      purchasePrice: 100,
      salePrice: 150,
      stockQuantity: 10,
    },
  });

  const customer = await prisma.customer.create({
    data: { code: `C-${suffix}`, name: 'Ledger customer', openingBalance: 0, balance: 0 },
  });

  return { productId: product.id, customerId: customer.id };
}

/** Two pieces at 150, so an invoice of 300. */
function twoPieces(productId: string) {
  return [{ productId, quantity: 2, unitPrice: 150, discount: 0 }];
}

/** The money the customer pays before the invoice is written. */
async function payInAdvance(customerId: string, amount: number): Promise<void> {
  await prisma.payment.create({
    data: {
      number: `ADV-${randomUUID().slice(0, 8)}`,
      direction: 'RECEIVE',
      customerId,
      amount,
      allocatedAmount: 0,
      method: 'CASH',
    },
  });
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

describe('a sale in the book', () => {
  test('the invoice, the money and the stock are written in one go', async () => {
    const { productId, customerId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 100,
        paymentMethod: 'CASH',
        items: twoPieces(productId),
      },
      null,
    );

    expect(sale.total).toBe(300);
    expect(sale.paidAmount).toBe(100);
    expect(sale.balance).toBe(200);

    // The khata of the customer and the book say the same.
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.balance)).toBe(200);
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(200);

    // The money is in the cash of the shop.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(100);
    expect((await accountBalance(prisma, ACCOUNT_CODES.EASYPAISA)).balance).toBe(0);

    // The goods left the stock at what they cost the shop.
    expect((await accountBalance(prisma, ACCOUNT_CODES.SALES_REVENUE)).balance).toBe(-300);
    expect((await accountBalance(prisma, ACCOUNT_CODES.COST_OF_GOODS_SOLD)).balance).toBe(200);
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(-200);

    // The book balances.
    expect((await trialBalance(prisma)).balanced).toBe(true);

    // The stock is smaller.
    const product = await prisma.product.findUnique({ where: { id: productId } });
    expect(product?.stockQuantity).toBe(8);
  });

  test('the money of the counter goes to the account of the method', async () => {
    const { productId, customerId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 100,
        paymentMethod: 'EASYPAISA',
        items: twoPieces(productId),
      },
      null,
    );

    expect((await accountBalance(prisma, ACCOUNT_CODES.EASYPAISA)).balance).toBe(100);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);

    const payment = await prisma.payment.findFirst({ where: { saleId: sale.id } });
    expect(payment?.method).toBe('EASYPAISA');
  });

  test('an invoice that is not paid leaves the money on the khata', async () => {
    const { productId, customerId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 0,
        items: twoPieces(productId),
      },
      null,
    );

    expect(sale.paidAmount).toBe(0);
    expect(sale.balance).toBe(300);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(300);
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('a sale that is paid in part leaves the rest on the khata', async () => {
    const { productId, customerId } = await buildShop();

    // 300 rupees of goods, 100 rupees received at the counter.
    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 100,
        paymentMethod: 'CASH',
        items: twoPieces(productId),
      },
      null,
    );

    expect(sale.total).toBe(300);
    expect(sale.paidAmount).toBe(100);
    expect(sale.balance).toBe(200);
    expect(sale.paymentStatus).toBe('PARTIAL');

    // The khata of the customer shows only what is still owed.
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.balance)).toBe(200);
    expect(Number(customer?.advanceBalance)).toBe(0);

    // The book says the same: 300 on the account of the customer, 100 of it
    // paid, so 200 is still owed.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(200);

    // Only the money that was received is in the cash of the shop.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(100);

    // The whole invoice is revenue, even the part that is not paid yet.
    expect((await accountBalance(prisma, ACCOUNT_CODES.SALES_REVENUE)).balance).toBe(-300);

    // The entry of the sale has the whole invoice on the account of the
    // customer, and the entry of the money takes 100 of it back.
    const saleEntry = await prisma.journalEntry.findUnique({
      where: { sourceType_sourceId: { sourceType: 'SALE', sourceId: `SALE:${sale.id}` } },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    const receivable = saleEntry?.lines.find(
      (line) => line.account.code === ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
    );
    expect(Number(receivable?.debit)).toBe(300);
    expect(Number(receivable?.credit)).toBe(0);

    const paymentEntry = await prisma.journalEntry.findFirst({
      where: { sourceType: 'PAYMENT', sourceId: { startsWith: 'PAYMENT:' } },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    const cashLine = paymentEntry?.lines.find(
      (line) => line.account.code === ACCOUNT_CODES.CASH,
    );
    expect(Number(cashLine?.debit)).toBe(100);

    // The book balances and the payment is only used for this invoice.
    expect((await trialBalance(prisma)).balanced).toBe(true);

    const payment = await prisma.payment.findFirst({ where: { saleId: sale.id } });
    expect(Number(payment?.amount)).toBe(100);
    expect(Number(payment?.allocatedAmount)).toBe(100);
  });
});

describe('the advance of a customer', () => {
  test('it is used on the oldest invoice that is still open', async () => {
    const { productId, customerId } = await buildShop();

    // An old invoice that nobody paid yet.
    const old = await createSale(
      { customerId, discount: 0, paidAmount: 0, items: twoPieces(productId) },
      null,
    );

    // The customer pays in advance.
    await payInAdvance(customerId, 100);

    // A new invoice is written, and the advance is used while it is written.
    await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 0,
        items: [{ productId, quantity: 1, unitPrice: 150, discount: 0 }],
      },
      null,
    );

    const oldAfter = await prisma.sale.findUnique({ where: { id: old.id } });
    expect(Number(oldAfter?.paidAmount)).toBe(100);
    expect(Number(oldAfter?.balance)).toBe(200);

    // The money went to the oldest invoice, not to the new one.
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.balance)).toBe(350);
    expect(Number(customer?.advanceBalance)).toBe(0);

    // The book says the same.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(350);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(100);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES)).balance).toBe(0);
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('cancelling a sale', () => {
  test('the entries are undone and the balances come back', async () => {
    const { productId, customerId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 100,
        paymentMethod: 'CASH',
        items: twoPieces(productId),
      },
      null,
    );

    await cancelSale(sale.id, 'The wrong invoice', null);

    const cancelled = await prisma.sale.findUnique({ where: { id: sale.id } });
    expect(cancelled?.status).toBe('CANCELLED');
    expect(Number(cancelled?.balance)).toBe(0);

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.balance)).toBe(0);

    // The book is empty again for this invoice.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(0);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);
    expect((await accountBalance(prisma, ACCOUNT_CODES.SALES_REVENUE)).balance).toBe(0);
    expect((await accountBalance(prisma, ACCOUNT_CODES.COST_OF_GOODS_SOLD)).balance).toBe(0);
    expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(0);
    expect((await trialBalance(prisma)).balanced).toBe(true);

    // The stock is back.
    const product = await prisma.product.findUnique({ where: { id: productId } });
    expect(product?.stockQuantity).toBe(10);
  });

  test('the advance that was used on the invoice goes back', async () => {
    const { productId, customerId } = await buildShop();

    const old = await createSale(
      { customerId, discount: 0, paidAmount: 0, items: twoPieces(productId) },
      null,
    );

    await payInAdvance(customerId, 100);

    await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 0,
        items: [{ productId, quantity: 1, unitPrice: 150, discount: 0 }],
      },
      null,
    );

    // The invoice that used the advance is cancelled.
    await cancelSale(old.id, 'The wrong invoice', null);

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.balance)).toBe(150);
    expect(Number(customer?.advanceBalance)).toBe(0);

    // The book says the same.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(150);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES)).balance).toBe(0);
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('the backfill and the live sales', () => {
  test('a sale that is already in the book is not written again', async () => {
    const { productId, customerId } = await buildShop();

    const sale = await createSale(
      {
        customerId,
        discount: 0,
        paidAmount: 100,
        paymentMethod: 'CASH',
        items: twoPieces(productId),
      },
      null,
    );

    const payment = await prisma.payment.findFirst({ where: { saleId: sale.id } });

    const first = await runBackfill();
    const second = await runBackfill();

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    // The entry of the sale is still the one entry.
    const saleEntries = await prisma.journalEntry.findMany({
      where: { sourceType: 'SALE', sourceId: `SALE:${sale.id}` },
    });
    expect(saleEntries.length).toBe(1);

    // The entry of the payment as well.
    const paymentEntries = await prisma.journalEntry.findMany({
      where: { sourceType: 'PAYMENT', sourceId: `PAYMENT:${payment?.id}` },
    });
    expect(paymentEntries.length).toBe(1);

    // The book still balances and still says the same about the customer.
    expect((await trialBalance(prisma)).balanced).toBe(true);
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(200);
  });
});
