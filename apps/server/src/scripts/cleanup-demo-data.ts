/**
 * Removes the test records that the automated UI checks leave behind.
 *
 * The browser verification scripts create a product, a customer, a supplier,
 * a sale, a payment and a return with a well known prefix. When they are run
 * against a working database those rows stay behind and clutter the lists.
 *
 * This script deletes every record with one of those prefixes together with
 * the transactions that belong to them, so the shop data stays clean.
 *
 * Nothing is deleted without being listed first: the script prints the full
 * list of the records it would remove, together with the effect on the
 * balances and on the invoice numbering. The deletion only happens when
 * `--execute` is given.
 *
 * Run it with:
 *   bun run db:cleanup-demo            # shows the list, deletes nothing
 *   bun run db:cleanup-demo -- --execute  # deletes the listed records
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, '../../../..', '.env') });

const prisma = new PrismaClient();

/** Name prefixes that mark a record as test data. */
const TEST_PREFIXES = [
  'Test ',
  'Phase1 ',
  'Phase2 ',
  'Phase3 ',
  'ZZ Pagetest',
  'Settlement ',
  'Actions Test ',
];

function isTestName(name: string): boolean {
  return TEST_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** Everything the cleanup would remove, collected before anything is deleted. */
interface CleanupPlan {
  products: { id: string; name: string; sku: string }[];
  customers: { id: string; name: string; code: string }[];
  suppliers: { id: string; name: string; code: string }[];
  sales: { id: string; invoiceNumber: string; total: string }[];
  purchases: { id: string; referenceNumber: string; total: string }[];
  payments: { id: string; number: string; amount: string; direction: string }[];
  paymentAllocations: { id: string; paymentNumber: string; amount: string }[];
  saleReturns: { id: string; number: string; total: string }[];
  purchaseReturns: { id: string; number: string; total: string }[];
  adjustments: { id: string; number: string; productName: string; quantity: number }[];
  stockMovements: { id: string; productName: string; type: string; quantity: number }[];
  /** The parties whose stored balance changes when the records go. */
  balances: { name: string; type: 'customer' | 'supplier'; before: string; after: string }[];
  /** The next number of each document series after the deletion. */
  numbering: { series: string; nextBefore: string; nextAfter: string }[];
}

async function buildPlan(): Promise<CleanupPlan> {
  const products = await prisma.product.findMany({
    where: { OR: TEST_PREFIXES.map((prefix) => ({ name: { startsWith: prefix } })) },
    select: { id: true, name: true, sku: true },
  });
  const productIds = products.map((product) => product.id);

  const customers = await prisma.customer.findMany({
    where: { OR: TEST_PREFIXES.map((prefix) => ({ name: { startsWith: prefix } })) },
    select: { id: true, name: true, code: true },
  });
  const customerIds = customers.map((customer) => customer.id);

  const suppliers = await prisma.supplier.findMany({
    where: { OR: TEST_PREFIXES.map((prefix) => ({ name: { startsWith: prefix } })) },
    select: { id: true, name: true, code: true },
  });
  const supplierIds = suppliers.map((supplier) => supplier.id);

  // Sales and purchases that carry a test party or a test product.
  const saleItems = await prisma.saleItem.findMany({
    where: { productId: { in: productIds } },
    select: { saleId: true },
  });
  const purchaseItems = await prisma.purchaseItem.findMany({
    where: { productId: { in: productIds } },
    select: { purchaseId: true },
  });

  const saleIds = new Set(saleItems.map((item) => item.saleId));
  const purchaseIds = new Set(purchaseItems.map((item) => item.purchaseId));

  for (const sale of await prisma.sale.findMany({ select: { id: true, customerId: true } })) {
    if (sale.customerId && customerIds.includes(sale.customerId)) saleIds.add(sale.id);
  }
  for (const purchase of await prisma.purchase.findMany({ select: { id: true, supplierId: true } })) {
    if (purchase.supplierId && supplierIds.includes(purchase.supplierId)) purchaseIds.add(purchase.id);
  }

  const saleIdList = [...saleIds];
  const purchaseIdList = [...purchaseIds];

  // Returns that belong to a test sale, or that carry a test product.
  const returnItems = await prisma.saleReturnItem.findMany({
    where: { productId: { in: productIds } },
    select: { returnId: true },
  });
  const saleReturnIds = new Set(returnItems.map((item) => item.returnId));
  for (const saleReturn of await prisma.saleReturn.findMany({ select: { id: true, saleId: true } })) {
    if (saleReturn.saleId && saleIds.has(saleReturn.saleId)) saleReturnIds.add(saleReturn.id);
  }

  const purchaseReturnItems = await prisma.purchaseReturnItem.findMany({
    where: { productId: { in: productIds } },
    select: { returnId: true },
  });
  const purchaseReturnIds = new Set(purchaseReturnItems.map((item) => item.returnId));
  for (const purchaseReturn of await prisma.purchaseReturn.findMany({ select: { id: true, purchaseId: true } })) {
    if (purchaseReturn.purchaseId && purchaseIds.has(purchaseReturn.purchaseId)) {
      purchaseReturnIds.add(purchaseReturn.id);
    }
  }

  // Payments that settle a test invoice, or that name a test party.
  const payments = await prisma.payment.findMany({
    where: {
      OR: [
        { saleId: { in: saleIdList } },
        { purchaseId: { in: purchaseIdList } },
        { customerId: { in: customerIds } },
        { supplierId: { in: supplierIds } },
      ],
    },
    select: { id: true, number: true, amount: true, direction: true, customerId: true, supplierId: true },
  });
  const paymentIds = payments.map((payment) => payment.id);

  const allocations = await prisma.paymentAllocation.findMany({
    where: { paymentId: { in: paymentIds } },
    select: { id: true, paymentId: true, amount: true, saleId: true, purchaseId: true },
  });

  const adjustments = await prisma.stockAdjustment.findMany({
    where: { productId: { in: productIds } },
    select: { id: true, number: true, productId: true, quantity: true },
  });

  const movements = await prisma.stockMovement.findMany({
    where: { productId: { in: productIds } },
    select: { id: true, productId: true, type: true, quantity: true },
  });

  const productName = (id: string) => products.find((product) => product.id === id)?.name ?? id;
  const paymentNumber = (id: string) => payments.find((payment) => payment.id === id)?.number ?? id;

  // The balances of the parties that keep their records. The balance is
  // stored in the party row, so it has to be written again after the deletion.
  const balances: CleanupPlan['balances'] = [];
  const partyIds = [
    ...customerIds.map((id) => ({ id, type: 'customer' as const })),
    ...supplierIds.map((id) => ({ id, type: 'supplier' as const })),
  ];
  for (const party of partyIds) {
    if (party.type === 'customer') {
      const customer = await prisma.customer.findUnique({
        where: { id: party.id },
        select: { name: true, openingBalance: true, balance: true },
      });
      if (!customer) continue;
      const aggregate = await prisma.sale.aggregate({
        where: { customerId: party.id, status: 'COMPLETED' },
        _sum: { balance: true },
      });
      const after = Number(customer.openingBalance) + Number(aggregate._sum.balance ?? 0);
      balances.push({
        name: customer.name,
        type: 'customer',
        before: customer.balance.toString(),
        after: after.toFixed(2),
      });
    } else {
      const supplier = await prisma.supplier.findUnique({
        where: { id: party.id },
        select: { name: true, openingBalance: true, balance: true },
      });
      if (!supplier) continue;
      const aggregate = await prisma.purchase.aggregate({
        where: { supplierId: party.id, status: 'COMPLETED' },
        _sum: { balance: true },
      });
      const after = Number(supplier.openingBalance) + Number(aggregate._sum.balance ?? 0);
      balances.push({
        name: supplier.name,
        type: 'supplier',
        before: supplier.balance.toString(),
        after: after.toFixed(2),
      });
    }
  }

  // The invoice numbers are derived from the newest document of the same year
  // and the same prefix, so the next number is worked out the same way here.
  // When the newest document of the year is a test one, the next number
  // changes.
  const numbering: CleanupPlan['numbering'] = [];
  const year = new Date().getFullYear();

  /** The number the service would give out next for a series. */
  const nextNumber = (prefix: string, numbers: string[]) => {
    const pattern = `${prefix}-${year}-`;
    const sequences = numbers
      .filter((number) => number.startsWith(pattern))
      .map((number) => Number.parseInt(number.slice(pattern.length), 10) || 0);
    return `${pattern}${String((sequences.length > 0 ? Math.max(...sequences) : 0) + 1).padStart(4, '0')}`;
  };

  const shop = await prisma.shop.findFirst({ select: { invoicePrefix: true } });
  const salePrefix = shop?.invoicePrefix ?? 'INV';
  const purchasePrefix = `PO${salePrefix}`;

  const saleNumbers = (await prisma.sale.findMany({ select: { invoiceNumber: true } })).map(
    (sale) => sale.invoiceNumber,
  );
  const saleNumbersAfter = (
    await prisma.sale.findMany({
      where: { id: { notIn: saleIdList } },
      select: { invoiceNumber: true },
    })
  ).map((sale) => sale.invoiceNumber);
  const nextSale = nextNumber(salePrefix, saleNumbersAfter);
  if (nextNumber(salePrefix, saleNumbers) !== nextSale) {
    numbering.push({
      series: 'sales',
      nextBefore: nextNumber(salePrefix, saleNumbers),
      nextAfter: nextSale,
    });
  }

  const purchaseNumbers = (await prisma.purchase.findMany({ select: { referenceNumber: true } })).map(
    (purchase) => purchase.referenceNumber,
  );
  const purchaseNumbersAfter = (
    await prisma.purchase.findMany({
      where: { id: { notIn: purchaseIdList } },
      select: { referenceNumber: true },
    })
  ).map((purchase) => purchase.referenceNumber);
  const nextPurchase = nextNumber(purchasePrefix, purchaseNumbersAfter);
  if (nextNumber(purchasePrefix, purchaseNumbers) !== nextPurchase) {
    numbering.push({
      series: 'purchases',
      nextBefore: nextNumber(purchasePrefix, purchaseNumbers),
      nextAfter: nextPurchase,
    });
  }

  const paymentNumbers = (await prisma.payment.findMany({ select: { number: true } })).map(
    (payment) => payment.number,
  );
  const paymentNumbersAfter = (
    await prisma.payment.findMany({
      where: { id: { notIn: paymentIds } },
      select: { number: true },
    })
  ).map((payment) => payment.number);
  const nextPayment = nextNumber('PAY', paymentNumbersAfter);
  if (nextNumber('PAY', paymentNumbers) !== nextPayment) {
    numbering.push({
      series: 'payments',
      nextBefore: nextNumber('PAY', paymentNumbers),
      nextAfter: nextPayment,
    });
  }

  return {
    products,
    customers,
    suppliers,
    sales: (
      await prisma.sale.findMany({
        where: { id: { in: saleIdList } },
        select: { id: true, invoiceNumber: true, total: true },
        orderBy: { invoiceNumber: 'asc' },
      })
    ).map((sale) => ({ id: sale.id, invoiceNumber: sale.invoiceNumber, total: sale.total.toString() })),
    purchases: (
      await prisma.purchase.findMany({
        where: { id: { in: purchaseIdList } },
        select: { id: true, referenceNumber: true, total: true },
        orderBy: { referenceNumber: 'asc' },
      })
    ).map((purchase) => ({
      id: purchase.id,
      referenceNumber: purchase.referenceNumber,
      total: purchase.total.toString(),
    })),
    payments: payments
      .map((payment) => ({
        id: payment.id,
        number: payment.number,
        amount: payment.amount.toString(),
        direction: payment.direction,
      }))
      .sort((a, b) => a.number.localeCompare(b.number)),
    paymentAllocations: allocations
      .map((allocation) => ({
        id: allocation.id,
        paymentNumber: paymentNumber(allocation.paymentId),
        amount: allocation.amount.toString(),
      }))
      .sort((a, b) => a.paymentNumber.localeCompare(b.paymentNumber)),
    saleReturns: (
      await prisma.saleReturn.findMany({
        where: { id: { in: [...saleReturnIds] } },
        select: { id: true, number: true, total: true },
        orderBy: { number: 'asc' },
      })
    ).map((saleReturn) => ({
      id: saleReturn.id,
      number: saleReturn.number,
      total: saleReturn.total.toString(),
    })),
    purchaseReturns: (
      await prisma.purchaseReturn.findMany({
        where: { id: { in: [...purchaseReturnIds] } },
        select: { id: true, number: true, total: true },
        orderBy: { number: 'asc' },
      })
    ).map((purchaseReturn) => ({
      id: purchaseReturn.id,
      number: purchaseReturn.number,
      total: purchaseReturn.total.toString(),
    })),
    adjustments: adjustments
      .map((adjustment) => ({
        id: adjustment.id,
        number: adjustment.number,
        productName: productName(adjustment.productId),
        quantity: adjustment.quantity,
      }))
      .sort((a, b) => a.number.localeCompare(b.number)),
    stockMovements: movements
      .map((movement) => ({
        id: movement.id,
        productName: productName(movement.productId),
        type: movement.type,
        quantity: movement.quantity,
      }))
      .sort((a, b) => a.productName.localeCompare(b.productName)),
    balances,
    numbering,
  };
}

/** Prints the full list of the records that would be removed. */
function printPlan(plan: CleanupPlan): void {
  const section = (title: string, rows: string[]): void => {
    console.log(`\n${title} (${rows.length})`);
    for (const row of rows) console.log(`  - ${row}`);
  };

  section(
    'Products',
    plan.products.map((product) => `${product.name} [${product.sku}]`),
  );
  section(
    'Customers',
    plan.customers.map((customer) => `${customer.name} [${customer.code}]`),
  );
  section(
    'Suppliers',
    plan.suppliers.map((supplier) => `${supplier.name} [${supplier.code}]`),
  );
  section(
    'Sales (invoices)',
    plan.sales.map((sale) => `${sale.invoiceNumber} total ${sale.total}`),
  );
  section(
    'Purchases',
    plan.purchases.map((purchase) => `${purchase.referenceNumber} total ${purchase.total}`),
  );
  section(
    'Payments',
    plan.payments.map((payment) => `${payment.number} ${payment.direction} ${payment.amount}`),
  );
  section(
    'Payment allocations',
    plan.paymentAllocations.map(
      (allocation) => `${allocation.paymentNumber} ${allocation.amount}`,
    ),
  );
  section(
    'Sale returns',
    plan.saleReturns.map((saleReturn) => `${saleReturn.number} total ${saleReturn.total}`),
  );
  section(
    'Purchase returns',
    plan.purchaseReturns.map((purchaseReturn) => `${purchaseReturn.number} total ${purchaseReturn.total}`),
  );
  section(
    'Stock adjustments',
    plan.adjustments.map(
      (adjustment) => `${adjustment.number} ${adjustment.productName} ${adjustment.quantity}`,
    ),
  );
  section(
    'Stock movements',
    plan.stockMovements.map(
      (movement) => `${movement.productName} ${movement.type} ${movement.quantity}`,
    ),
  );
  section(
    'Balances that change',
    plan.balances.map((balance) => `${balance.type} ${balance.name}: ${balance.before} -> ${balance.after}`),
  );
  section(
    'Invoice numbering (the number the next document of the same year gets)',
    plan.numbering.map((entry) => `${entry.series}: ${entry.nextBefore} -> ${entry.nextAfter}`),
  );
}

export async function runCleanup(execute: boolean): Promise<void> {
  const plan = await buildPlan();
  printPlan(plan);

  const counts = {
    products: plan.products.length,
    customers: plan.customers.length,
    suppliers: plan.suppliers.length,
    sales: plan.sales.length,
    purchases: plan.purchases.length,
    payments: plan.payments.length,
    paymentAllocations: plan.paymentAllocations.length,
    saleReturns: plan.saleReturns.length,
    purchaseReturns: plan.purchaseReturns.length,
    adjustments: plan.adjustments.length,
    stockMovements: plan.stockMovements.length,
  };

  if (!execute) {
    console.log('\nNothing was deleted. Run the command again with --execute to remove these records.');
    return;
  }

  const productIds = plan.products.map((product) => product.id);
  const customerIds = plan.customers.map((customer) => customer.id);
  const supplierIds = plan.suppliers.map((supplier) => supplier.id);
  const saleIdList = plan.sales.map((sale) => sale.id);
  const purchaseIdList = plan.purchases.map((purchase) => purchase.id);
  const paymentIds = plan.payments.map((payment) => payment.id);
  const saleReturnIds = plan.saleReturns.map((saleReturn) => saleReturn.id);
  const purchaseReturnIds = plan.purchaseReturns.map((purchaseReturn) => purchaseReturn.id);

  // The order matters, because the relations restrict the deletion.
  await prisma.$transaction(async (tx) => {
    if (paymentIds.length) {
      await tx.payment.deleteMany({ where: { id: { in: paymentIds } } });
    }
    if (saleReturnIds.length) {
      await tx.saleReturn.deleteMany({ where: { id: { in: saleReturnIds } } });
    }
    if (purchaseReturnIds.length) {
      await tx.purchaseReturn.deleteMany({ where: { id: { in: purchaseReturnIds } } });
    }
    if (saleIdList.length) {
      await tx.sale.deleteMany({ where: { id: { in: saleIdList } } });
    }
    if (purchaseIdList.length) {
      await tx.purchase.deleteMany({ where: { id: { in: purchaseIdList } } });
    }
    if (productIds.length) {
      await tx.stockAdjustment.deleteMany({ where: { productId: { in: productIds } } });
      await tx.stockMovement.deleteMany({ where: { productId: { in: productIds } } });
      await tx.product.deleteMany({ where: { id: { in: productIds } } });
    }
    if (customerIds.length) {
      await tx.customer.deleteMany({ where: { id: { in: customerIds } } });
    }
    if (supplierIds.length) {
      await tx.supplier.deleteMany({ where: { id: { in: supplierIds } } });
    }

    // The stored balances of the parties have to be written again.
    for (const balance of plan.balances) {
      if (balance.type === 'customer') {
        await tx.customer.updateMany({
          where: { name: balance.name },
          data: { balance: balance.after },
        });
      } else {
        await tx.supplier.updateMany({
          where: { name: balance.name },
          data: { balance: balance.after },
        });
      }
    }
  });

  console.log('\nRemoved test records:', counts);
}

/** Runs the cleanup and closes the database connection. */
export async function main(): Promise<void> {
  try {
    const execute = process.argv.includes('--execute');
    await runCleanup(execute);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && /scripts[/\\]cleanup-demo-data\.(js|ts)$/.test(process.argv[1])) {
  void main();
}

