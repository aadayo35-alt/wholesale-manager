/**
 * Tests for the book of a payment.
 *
 * A payment has to reach the general ledger in the same transaction as the
 * payment itself: the cash or the bank moves exactly once, the part of the
 * money that is used on bills settles what the party owes, the rest stays on
 * the account of the party as an advance, and reversing the payment undoes
 * all of it without deleting a single line.
 *
 * The tests run against the dedicated test database, so the books of the
 * installation are never touched.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ACCOUNT_CODES } from '@wholesale/constants';
import { prisma } from '../src/lib/prisma.js';
import { createSale } from '../src/services/sales.service.js';
import {
  allocatePayment,
  createPayment,
  reversePayment,
} from '../src/services/payments.service.js';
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
      sku: `PAY-${suffix}`,
      name: 'Payment product',
      avgCost: 100,
      purchasePrice: 100,
      salePrice: 150,
      stockQuantity: 10,
    },
  });

  const customer = await prisma.customer.create({
    data: { code: `C-${suffix}`, name: 'Payment customer', openingBalance: 0, balance: 0 },
  });

  const supplier = await prisma.supplier.create({
    data: { code: `S-${suffix}`, name: 'Payment supplier', openingBalance: 0, balance: 0 },
  });

  return { productId: product.id, customerId: customer.id, supplierId: supplier.id };
}

/** Two pieces at 150, so an invoice of 300 that nobody has paid yet. */
async function openInvoice(
  productId: string,
  customerId: string,
): Promise<{ id: string; total: number }> {
  const sale = await createSale(
    {
      customerId,
      discount: 0,
      paidAmount: 0,
      items: [{ productId, quantity: 2, unitPrice: 150, discount: 0 }],
    },
    null,
  );

  return { id: sale.id, total: sale.total };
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

describe('a payment in the book', () => {
  test('the money received from a customer settles what the customer owes', async () => {
    const { productId, customerId } = await buildShop();
    const sale = await openInvoice(productId, customerId);

    const payment = await createPayment(
      {
        direction: 'RECEIVE',
        amount: 100,
        method: 'CASH',
        customerId,
        allocations: [{ saleId: sale.id, amount: 100 }],
      },
      null,
    );

    expect(payment.allocatedAmount).toBe(100);
    expect(payment.unallocatedAmount).toBe(0);

    // The money is in the cash of the shop.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(100);

    // The customer owes the rest of the invoice.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(200);

    // Nothing is left as an advance.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES)).balance).toBe(0);

    // The invoice says the same.
    const after = await prisma.sale.findUnique({ where: { id: sale.id } });
    expect(Number(after?.paidAmount)).toBe(100);
    expect(Number(after?.balance)).toBe(200);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('the money that is not used on a bill stays an advance', async () => {
    const { customerId } = await buildShop();

    const payment = await createPayment(
      {
        direction: 'RECEIVE',
        amount: 500,
        method: 'CASH',
        customerId,
      },
      null,
    );

    expect(payment.allocatedAmount).toBe(0);
    expect(payment.unallocatedAmount).toBe(500);

    // The cash of the shop is bigger.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(500);

    // The money is on the account of the customer as an advance.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES)).balance).toBe(-500);
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES, customerId)).toBe(-500);

    // The customer does not owe anything yet.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(0);

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.advanceBalance)).toBe(500);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('the money that is paid to a supplier goes to the account of the method', async () => {
    const { supplierId } = await buildShop();

    await createPayment(
      {
        direction: 'PAY',
        amount: 300,
        method: 'EASYPAISA',
        supplierId,
      },
      null,
    );

    // The money left the account of the method.
    expect((await accountBalance(prisma, ACCOUNT_CODES.EASYPAISA)).balance).toBe(-300);
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);

    // The shop holds the money of the supplier as an advance.
    expect((await accountBalance(prisma, ACCOUNT_CODES.SUPPLIER_ADVANCES)).balance).toBe(300);

    const supplier = await prisma.supplier.findUnique({ where: { id: supplierId } });
    expect(Number(supplier?.advanceBalance)).toBe(300);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('using an advance on a bill', () => {
  test('the cash does not move a second time', async () => {
    const { productId, customerId } = await buildShop();
    const sale = await openInvoice(productId, customerId);

    const payment = await createPayment(
      {
        direction: 'RECEIVE',
        amount: 500,
        method: 'CASH',
        customerId,
      },
      null,
    );

    const updated = await allocatePayment(payment.id, [{ saleId: sale.id, amount: 200 }]);

    expect(updated.allocatedAmount).toBe(200);
    expect(updated.unallocatedAmount).toBe(300);

    // The cash of the shop has not moved: the money was already there.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(500);

    // The money left the advance account and settled the invoice.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES)).balance).toBe(-300);
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(100);

    // The invoice says the same.
    const after = await prisma.sale.findUnique({ where: { id: sale.id } });
    expect(Number(after?.paidAmount)).toBe(200);
    expect(Number(after?.balance)).toBe(100);

    // The entry of the use of the advance is written.
    const allocation = await prisma.paymentAllocation.findFirst({
      where: { paymentId: payment.id },
      select: { id: true },
    });
    expect(allocation).not.toBeNull();

    const entry = await prisma.journalEntry.findUnique({
      where: {
        sourceType_sourceId: {
          sourceType: 'ALLOCATION',
          sourceId: `ALLOCATION:${allocation?.id}`,
        },
      },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    expect(entry).not.toBeNull();

    const advanceLine = entry?.lines.find(
      (line) => line.account.code === ACCOUNT_CODES.CUSTOMER_ADVANCES,
    );
    expect(Number(advanceLine?.debit)).toBe(200);

    const receivableLine = entry?.lines.find(
      (line) => line.account.code === ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
    );
    expect(Number(receivableLine?.credit)).toBe(200);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('reversing a payment', () => {
  test('the cash comes back and the invoice is open again', async () => {
    const { productId, customerId } = await buildShop();
    const sale = await openInvoice(productId, customerId);

    const payment = await createPayment(
      {
        direction: 'RECEIVE',
        amount: 100,
        method: 'CASH',
        customerId,
        allocations: [{ saleId: sale.id, amount: 100 }],
      },
      null,
    );

    await reversePayment(payment.id, 'The customer came back');

    // The cash of the shop is empty again.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);

    // The customer owes the whole invoice again.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(300);

    const after = await prisma.sale.findUnique({ where: { id: sale.id } });
    expect(Number(after?.paidAmount)).toBe(0);
    expect(Number(after?.balance)).toBe(300);

    // The old entry is not deleted: it is undone by a new one.
    const reversals = await prisma.journalEntry.count({ where: { sourceType: 'REVERSAL' } });
    expect(reversals).toBe(1);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });

  test('the advance that was used on a bill goes back to the advance', async () => {
    const { productId, customerId } = await buildShop();
    const sale = await openInvoice(productId, customerId);

    const payment = await createPayment(
      {
        direction: 'RECEIVE',
        amount: 500,
        method: 'CASH',
        customerId,
      },
      null,
    );

    await allocatePayment(payment.id, [{ saleId: sale.id, amount: 200 }]);
    await reversePayment(payment.id);

    // The cash of the shop is empty again.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CASH)).balance).toBe(0);

    // There is no advance left.
    expect((await accountBalance(prisma, ACCOUNT_CODES.CUSTOMER_ADVANCES)).balance).toBe(0);

    // The customer owes the whole invoice again.
    expect(await partyBalance(prisma, ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customerId)).toBe(300);

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(Number(customer?.advanceBalance)).toBe(0);

    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});

describe('a payment that is refused', () => {
  test('nothing is written when the money does not fit the invoice', async () => {
    const { productId, customerId } = await buildShop();
    const sale = await openInvoice(productId, customerId);

    await expect(
      createPayment(
        {
          direction: 'RECEIVE',
          amount: 500,
          method: 'CASH',
          customerId,
          allocations: [{ saleId: sale.id, amount: 500 }],
        },
        null,
      ),
    ).rejects.toThrow();

    // The payment is not in the book of the shop.
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.paymentAllocation.count()).toBe(0);

    const paymentEntries = await prisma.journalEntry.count({
      where: { sourceType: 'PAYMENT' },
    });
    expect(paymentEntries).toBe(0);

    // Only the entry of the invoice is left.
    expect((await trialBalance(prisma)).balanced).toBe(true);
  });
});
