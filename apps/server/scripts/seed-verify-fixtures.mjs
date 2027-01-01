#!/usr/bin/env node
/**
 * Fills the verification database with the data the browser checks expect.
 *
 * The browser verification scripts need a shop with a few products, one
 * customer, one supplier, one invoice and one purchase. Without that data
 * they would either fail or - much worse - run against the database of the
 * shop and leave their test rows behind.
 *
 * The script refuses to run against anything but `wholesale_manager_test`, and
 * it empties that database first, so every run starts from the same state.
 *
 * Usage:
 *   DATABASE_URL=postgresql://.../wholesale_manager_test node scripts/seed-verify-fixtures.mjs
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const ALLOWED_DATABASE = 'wholesale_manager_test';

/** The name of the database the script is pointed at. */
async function currentDatabaseName() {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database() AS name');
  return rows[0]?.name ?? '';
}

/** Empties every table of the verification database. */
async function emptyDatabase() {
  const tables = await prisma.$queryRawUnsafe(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'`,
  );
  if (tables.length === 0) return;

  const names = tables.map((row) => `"${row.table_name}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`);
}

async function main() {
  const database = await currentDatabaseName();
  if (database !== ALLOWED_DATABASE) {
    console.error(
      `[fixtures] Refusing to run: the database is "${database}", but only "${ALLOWED_DATABASE}" is allowed.`,
    );
    process.exitCode = 1;
    return;
  }

  await emptyDatabase();

  const shop = await prisma.shop.create({
    data: {
      name: 'Muzamil Wholesale Shop',
      legalName: 'Muzamil Wholesale Shop',
      ownerName: 'Muzamil Shaikh',
      phone: '03123256980',
      secondaryPhone: '03327935485',
      email: 'info@muzamilwholesale.local',
      address: 'Near Salam Medical Center, Bakrani Road, Larkana',
      city: 'Larkana',
      province: 'Sindh',
      country: 'Pakistan',
      currency: 'PKR',
      categories: ['Confectionery', 'Grocery', 'Cold Drinks', 'Stationery'],
      invoicePrefix: 'MWS',
      fiscalYearStartMonth: 1,
    },
  });

  const admin = await prisma.user.create({
    data: {
      name: 'Muzamil Shaikh',
      email: (process.env.SEED_ADMIN_EMAIL ?? 'admin@muzamilwholesale.local').toLowerCase(),
      passwordHash: await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!', 12),
      role: 'OWNER',
      isActive: true,
    },
  });

  const categoryNames = ['Confectionery', 'Grocery', 'Cold Drinks', 'Stationery'];
  const categories = new Map();
  for (const name of categoryNames) {
    categories.set(name, await prisma.category.create({ data: { name, description: `${name} products` } }));
  }

  const samosa = await prisma.product.create({
    data: {
      sku: 'CONF-001',
      name: 'Samosa Packet',
      categoryId: categories.get('Confectionery').id,
      unit: 'PACKET',
      purchasePrice: 80,
      salePrice: 110,
      avgCost: 80,
      stockQuantity: 45,
      reorderLevel: 10,
    },
  });

  const oil = await prisma.product.create({
    data: {
      sku: 'GRO-002',
      name: 'Cooking Oil 5L',
      categoryId: categories.get('Grocery').id,
      unit: 'PACKET',
      purchasePrice: 1150,
      salePrice: 1290,
      avgCost: 1150,
      stockQuantity: 19,
      reorderLevel: 5,
    },
  });

  const cola = await prisma.product.create({
    data: {
      sku: 'CD-003',
      name: 'Cola 1.5L',
      categoryId: categories.get('Cold Drinks').id,
      unit: 'PIECE',
      purchasePrice: 140,
      salePrice: 160,
      avgCost: 140,
      stockQuantity: 108,
      reorderLevel: 10,
    },
  });

  await prisma.product.create({
    data: {
      sku: 'STAT-001',
      name: 'A4 Notebook',
      categoryId: categories.get('Stationery').id,
      unit: 'PIECE',
      purchasePrice: 45,
      salePrice: 65,
      avgCost: 45,
      stockQuantity: 3,
      reorderLevel: 5,
    },
  });

  const customer = await prisma.customer.create({
    data: { code: 'CUS-0001', name: 'Al-Madina Store', phone: '03001234567', address: 'Larkana' },
  });

  const supplier = await prisma.supplier.create({
    data: { code: 'SUP-0001', name: 'National Foods Pvt Ltd', phone: '03007654321', address: 'Karachi' },
  });

  const sale = await prisma.sale.create({
    data: {
      invoiceNumber: 'MWS-2026-0001',
      customerId: customer.id,
      userId: admin.id,
      status: 'COMPLETED',
      paymentStatus: 'PARTIAL',
      subtotal: 1840,
      total: 1840,
      paidAmount: 1000,
      balance: 840,
      createdAt: new Date('2026-12-31T04:24:58.525Z'),
      items: {
        create: [
          {
            productId: samosa.id,
            quantity: 5,
            pieceQuantity: 5,
            unitLabel: 'PIECE',
            unitPrice: 110,
            total: 550,
            unitCost: 80,
          },
          {
            productId: oil.id,
            quantity: 1,
            pieceQuantity: 1,
            unitLabel: 'PIECE',
            unitPrice: 1290,
            total: 1290,
            unitCost: 1150,
          },
        ],
      },
    },
  });

  await prisma.purchase.create({
    data: {
      referenceNumber: 'POMWS-2026-0001',
      supplierId: supplier.id,
      userId: admin.id,
      status: 'COMPLETED',
      paymentStatus: 'PARTIAL',
      subtotal: 14000,
      total: 14000,
      paidAmount: 2000,
      balance: 12000,
      createdAt: new Date('2026-12-31T04:25:05.816Z'),
      items: {
        create: [
          {
            productId: cola.id,
            quantity: 100,
            pieceQuantity: 100,
            unitLabel: 'PIECE',
            unitCost: 140,
            total: 14000,
          },
        ],
      },
    },
  });

  // The balances of the parties are stored in their own row.
  await prisma.customer.update({ where: { id: customer.id }, data: { balance: 840 } });
  await prisma.supplier.update({ where: { id: supplier.id }, data: { balance: 12000 } });

  // The stock movements explain the current stock of the products.
  const movements = [
    { productId: samosa.id, type: 'SALE', quantity: -5, balanceAfter: 45, reference: sale.invoiceNumber },
    { productId: oil.id, type: 'SALE', quantity: -1, balanceAfter: 19, reference: sale.invoiceNumber },
    { productId: cola.id, type: 'PURCHASE', quantity: 100, balanceAfter: 108, reference: 'POMWS-2026-0001' },
    {
      productId: (await prisma.product.findUnique({ where: { sku: 'STAT-001' } })).id,
      type: 'ADJUSTMENT',
      quantity: 3,
      balanceAfter: 3,
      reference: 'Opening stock',
    },
  ];
  for (const movement of movements) {
    await prisma.stockMovement.create({ data: { ...movement, userId: admin.id } });
  }

  console.log(`[fixtures] ${ALLOWED_DATABASE} is ready (shop ${shop.name})`);
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
