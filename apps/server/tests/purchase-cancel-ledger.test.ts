/**
 * A cancelled purchase must leave nothing behind in the book.
 * Runs against the dedicated test database only.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_CODES } from '@wholesale/constants';
import { prisma } from '../src/lib/prisma.js';
import { createPurchase } from '../src/services/purchases.service.js';
import { cancelPurchase } from '../src/services/cancellation.service.js';
import { accountBalance, partyBalance, trialBalance } from '../src/services/accounting.service.js';

async function reset(): Promise<void> {
  await prisma.journalLine.deleteMany({});
  await prisma.journalEntry.deleteMany({});
  await prisma.account.deleteMany({});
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

beforeEach(reset);
afterAll(reset);

describe('a cancelled purchase in the book', () => {
  for (const paidAmount of [0, 200]) {
    test(`bill of 500 with ${paidAmount} paid is fully undone`, async () => {
      const suffix = randomUUID().slice(0, 6);
      const product = await prisma.product.create({
        data: {
          sku: `PC-${suffix}`,
          name: 'Cancel product',
          avgCost: 100,
          purchasePrice: 100,
          salePrice: 150,
          stockQuantity: 10,
        },
      });
      const supplier = await prisma.supplier.create({
        data: { code: `S-${suffix}`, name: 'Cancel supplier', openingBalance: 0, balance: 0 },
      });

      const purchase = await createPurchase(
        {
          supplierId: supplier.id,
          paidAmount,
          items: [{ productId: product.id, quantity: 5, unitCost: 100 }],
        },
        null,
      );
      expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBe(500);

      await cancelPurchase(purchase.id, 'test', null);

      expect((await accountBalance(prisma, ACCOUNT_CODES.INVENTORY)).balance).toBeCloseTo(0);
      expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBeCloseTo(0);
      expect(
        await partyBalance(prisma, ACCOUNT_CODES.SUPPLIER_PAYABLES, supplier.id),
      ).toBeCloseTo(0);
      expect((await trialBalance(prisma)).balanced).toBe(true);

      const after = await prisma.supplier.findUnique({ where: { id: supplier.id } });
      expect(Number(after?.balance)).toBeCloseTo(0);
      const stock = await prisma.product.findUnique({ where: { id: product.id } });
      expect(stock?.stockQuantity).toBe(10);
    });
  }
});
