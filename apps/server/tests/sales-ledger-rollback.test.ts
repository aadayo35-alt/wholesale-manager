/**
 * A failure in the book has to undo the whole sale.
 *
 * The entry of the sale is written in the same transaction as the invoice,
 * the stock, the money of the counter and the khata of the customer. When
 * the book refuses the entry, nothing of the sale may stay behind.
 *
 * The book is broken on purpose here: the writing of the sale is replaced by
 * a function that throws, the way the book refuses an entry that does not
 * balance.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/lib/prisma.js';
import * as posting from '../src/services/accounting-posting.service.js';
import { createSale } from '../src/services/sales.service.js';

// The real book is kept aside, so it can be put back at the end.
const realPosting = { ...posting };

mock.module('../src/services/accounting-posting.service.ts', () => ({
  ...realPosting,
  postSale: () => {
    throw new Error('The book refused the entry');
  },
}));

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

beforeAll(async () => {
  await resetLedger();
  await resetShopData();
});

afterAll(async () => {
  // The real book is put back for the other test files.
  mock.module('../src/services/accounting-posting.service.ts', () => realPosting);

  await resetLedger();
  await resetShopData();
});

beforeEach(async () => {
  await resetLedger();
  await resetShopData();
});

describe('a sale that the book refuses', () => {
  test('nothing of the sale stays behind', async () => {
    const suffix = randomUUID().slice(0, 6);

    const product = await prisma.product.create({
      data: {
        sku: `REF-${suffix}`,
        name: 'Refused product',
        avgCost: 100,
        purchasePrice: 100,
        salePrice: 150,
        stockQuantity: 10,
      },
    });

    const customer = await prisma.customer.create({
      data: { code: `C-${suffix}`, name: 'Refused customer', openingBalance: 0, balance: 0 },
    });

    const promise = createSale(
      {
        customerId: customer.id,
        discount: 0,
        paidAmount: 100,
        paymentMethod: 'CASH',
        items: [{ productId: product.id, quantity: 2, unitPrice: 150, discount: 0 }],
      },
      null,
    );

    await expect(promise).rejects.toThrow('The book refused the entry');

    // No invoice, no money, no movement of the stock and nothing in the book.
    expect(await prisma.sale.count()).toBe(0);
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.paymentAllocation.count()).toBe(0);
    expect(await prisma.stockMovement.count()).toBe(0);
    expect(await prisma.journalEntry.count()).toBe(0);
    expect(await prisma.journalLine.count()).toBe(0);

    // The stock is untouched.
    const after = await prisma.product.findUnique({ where: { id: product.id } });
    expect(after?.stockQuantity).toBe(10);

    // The khata of the customer is untouched.
    const khata = await prisma.customer.findUnique({ where: { id: customer.id } });
    expect(Number(khata?.balance)).toBe(0);
  });
});
