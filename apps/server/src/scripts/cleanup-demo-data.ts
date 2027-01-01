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
 * Run it with: bun run db:cleanup-demo
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(here, '../../../..', '.env') });

const prisma = new PrismaClient();

/** Name prefixes that mark a record as test data. */
const TEST_PREFIXES = ['Test ', 'Phase2 ', 'Phase1 ', 'ZZ Pagetest'];

function isTestName(name: string): boolean {
  return TEST_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export async function runCleanup(): Promise<void> {
  const products = await prisma.product.findMany({
    where: { OR: TEST_PREFIXES.map((prefix) => ({ name: { startsWith: prefix } })) },
    select: { id: true, name: true },
  });
  const productIds = products.map((product) => product.id);

  const customers = await prisma.customer.findMany({
    where: { OR: TEST_PREFIXES.map((prefix) => ({ name: { startsWith: prefix } })) },
    select: { id: true, name: true },
  });
  const customerIds = customers.map((customer) => customer.id);

  const suppliers = await prisma.supplier.findMany({
    where: { OR: TEST_PREFIXES.map((prefix) => ({ name: { startsWith: prefix } })) },
    select: { id: true, name: true },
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
    select: { id: true },
  });

  const counts = {
    payments: payments.length,
    saleReturns: saleReturnIds.size,
    purchaseReturns: purchaseReturnIds.size,
    sales: saleIdList.length,
    purchases: purchaseIdList.length,
    products: productIds.length,
    customers: customerIds.length,
    suppliers: supplierIds.length,
  };

  // The order matters, because the relations restrict the deletion.
  if (payments.length) {
    await prisma.payment.deleteMany({ where: { id: { in: payments.map((p) => p.id) } } });
  }
  if (saleReturnIds.size) {
    await prisma.saleReturn.deleteMany({ where: { id: { in: [...saleReturnIds] } } });
  }
  if (purchaseReturnIds.size) {
    await prisma.purchaseReturn.deleteMany({ where: { id: { in: [...purchaseReturnIds] } } });
  }
  if (saleIdList.length) {
    await prisma.sale.deleteMany({ where: { id: { in: saleIdList } } });
  }
  if (purchaseIdList.length) {
    await prisma.purchase.deleteMany({ where: { id: { in: purchaseIdList } } });
  }
  if (productIds.length) {
    await prisma.stockAdjustment.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
  }
  if (customerIds.length) {
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
  }
  if (supplierIds.length) {
    await prisma.supplier.deleteMany({ where: { id: { in: supplierIds } } });
  }

  console.log('Removed test records:', counts);
}

/** Runs the cleanup and closes the database connection. */
export async function main(): Promise<void> {
  try {
    await runCleanup();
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
