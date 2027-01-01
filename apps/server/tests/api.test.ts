/**
 * API test suite.
 *
 * Runs against a live PostgreSQL database using a dedicated test schema, so it
 * never touches installation data.
 *
 * Usage:  bun run test
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';

const TEST_EMAIL = `test-${randomUUID().slice(0, 8)}@wholesale.test`;
const TEST_PASSWORD = 'TestPass123!';

const prisma = new PrismaClient();

let server: Server | null = null;
let baseUrl = '';
let token = '';
let productId = '';
let customerId = '';
let supplierId = '';

interface ApiResponse<T> {
  status: number;
  body: T;
}

async function call<T = any>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean; token?: string | null } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const authToken = options.token === undefined ? token : options.token;
  if (options.auth !== false && authToken) headers.Authorization = `Bearer ${authToken}`;

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  return { status: response.status, body: body as T };
}

/**
 * Empties the dedicated test database. The test database is never used for
 * installation data, so wiping it guarantees each run starts from a known
 * state (no leftover shops, products or invoices from earlier runs).
 */
async function resetTestDatabase(): Promise<void> {
  await prisma.saleReturnItem.deleteMany({});
  await prisma.saleReturn.deleteMany({});
  await prisma.purchaseReturnItem.deleteMany({});
  await prisma.purchaseReturn.deleteMany({});
  await prisma.payment.deleteMany({});
  await prisma.stockAdjustment.deleteMany({});
  await prisma.saleItem.deleteMany({});
  await prisma.purchaseItem.deleteMany({});
  await prisma.sale.deleteMany({});
  await prisma.purchase.deleteMany({});
  await prisma.stockMovement.deleteMany({});
  await prisma.session.deleteMany({});
  await prisma.product.deleteMany({});
  await prisma.customer.deleteMany({});
  await prisma.supplier.deleteMany({});
  await prisma.user.deleteMany({});
  await prisma.shop.deleteMany({});
}

beforeAll(async () => {
  // Start the real Express application on an ephemeral port.
  server = createServer(createApp());
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}/api/v1`;

  await resetTestDatabase();

  // Create an isolated test shop and owner account.
  const shop = await prisma.shop.create({
    data: {
      name: 'Test Wholesale Shop',
      ownerName: 'Test Owner',
      phone: '03000000000',
      address: 'Test Address',
      city: 'Test City',
      country: 'Pakistan',
      currency: 'PKR',
      categories: ['Grocery'],
      invoicePrefix: 'TST',
    },
  });

  await prisma.user.create({
    data: {
      name: 'Test Owner',
      email: TEST_EMAIL,
      passwordHash: await bcrypt.hash(TEST_PASSWORD, 12),
      role: 'OWNER',
    },
  });
});

afterAll(async () => {
  await resetTestDatabase();
  await prisma.$disconnect();
  server?.close();
});

describe('Health', () => {
  test('reports the service and database status', async () => {
    const response = await call('/health', { auth: false });
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.checks.database.status).toBe('up');
  });
});

describe('Public configuration', () => {
  test('exposes the shop profile without authentication', async () => {
    const response = await call('/config', { auth: false });
    expect(response.status).toBe(200);
    expect(response.body.data.shop.name).toBe('Test Wholesale Shop');
    expect(response.body.data.productName).toBe('Wholesale Manager');
  });
});

describe('Authentication', () => {
  test('rejects an invalid email format', async () => {
    const response = await call('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email: 'not-an-email', password: '' },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
    expect(response.body.error.details.email).toBeDefined();
  });

  test('rejects a wrong password', async () => {
    const response = await call('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email: TEST_EMAIL, password: 'wrong-password' },
    });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  test('signs in with valid credentials', async () => {
    const response = await call<{ data: { token: string; user: { role: string } } }>(
      '/auth/login',
      { method: 'POST', auth: false, body: { email: TEST_EMAIL, password: TEST_PASSWORD } },
    );
    expect(response.status).toBe(200);
    expect(response.body.data.user.role).toBe('OWNER');
    expect(typeof response.body.data.token).toBe('string');
    token = response.body.data.token;
  });

  test('returns the current user for a valid token', async () => {
    const response = await call('/auth/me');
    expect(response.status).toBe(200);
    expect(response.body.data.user.email).toBe(TEST_EMAIL);
  });

  test('rejects a protected route without a token', async () => {
    const response = await call('/dashboard/summary', { auth: false });
    expect(response.status).toBe(401);
  });
});

describe('Catalogue', () => {
  test('creates a product', async () => {
    const response = await call('/products', {
      method: 'POST',
      body: {
        sku: 'TEST-001',
        name: 'Test Product',
        unit: 'PIECE',
        purchasePrice: 50,
        salePrice: 75,
        stockQuantity: 20,
        reorderLevel: 5,
      },
    });
    expect(response.status).toBe(201);
    expect(response.body.data.sku).toBe('TEST-001');
    productId = response.body.data.id;
  });

  test('rejects a duplicate SKU', async () => {
    const response = await call('/products', {
      method: 'POST',
      body: {
        sku: 'TEST-001',
        name: 'Duplicate',
        unit: 'PIECE',
        purchasePrice: 1,
        salePrice: 1,
        stockQuantity: 1,
        reorderLevel: 0,
      },
    });
    expect(response.status).toBe(409);
  });

  test('rejects an invalid product', async () => {
    const response = await call('/products', {
      method: 'POST',
      body: { sku: 'X', name: '', unit: 'INVALID', purchasePrice: -1 },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.details).toBeDefined();
  });

  test('lists products with pagination metadata', async () => {
    const response = await call('/products?page=1&pageSize=10');
    expect(response.status).toBe(200);
    expect(response.body.data.total).toBeGreaterThanOrEqual(1);
    expect(response.body.data.page).toBe(1);
  });

  test('updates a product without touching the stock', async () => {
    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call(`/products/${productId}`, {
      method: 'PUT',
      body: {
        name: 'Test Product Updated',
        unit: 'PIECE',
        purchasePrice: 50,
        salePrice: 80,
        // Stock must never be changed through the product form.
        stockQuantity: 9999,
        reorderLevel: 5,
      },
    });

    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe('Test Product Updated');
    expect(response.body.data.salePrice).toBe(80);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(stockBefore);
  });
});

describe('Parties', () => {
  test('creates a customer', async () => {
    const response = await call('/customers', {
      method: 'POST',
      body: { name: 'Test Customer', phone: '03001112222', openingBalance: 0 },
    });
    expect(response.status).toBe(201);
    customerId = response.body.data.id;
  });

  test('creates a supplier', async () => {
    const response = await call('/suppliers', {
      method: 'POST',
      body: { name: 'Test Supplier', phone: '03003334444', openingBalance: 0 },
    });
    expect(response.status).toBe(201);
    supplierId = response.body.data.id;
  });
});

describe('Sales', () => {
  test('rejects a sale with no items', async () => {
    const response = await call('/sales', { method: 'POST', body: { items: [] } });
    expect(response.status).toBe(400);
  });

  test('rejects a sale exceeding available stock', async () => {
    const response = await call('/sales', {
      method: 'POST',
      body: {
        items: [{ productId, quantity: 99999, unitPrice: 75 }],
      },
    });
    expect(response.status).toBe(409);
    expect(response.body.error.message).toContain('Insufficient stock');
  });

  test('creates a sale and decrements stock', async () => {
    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call('/sales', {
      method: 'POST',
      body: {
        customerId,
        paidAmount: 100,
        items: [{ productId, quantity: 3, unitPrice: 75, discount: 0 }],
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.total).toBe(225);
    expect(response.body.data.paidAmount).toBe(100);
    expect(response.body.data.balance).toBe(125);
    expect(response.body.data.paymentStatus).toBe('PARTIAL');
    expect(response.body.data.invoiceNumber).toMatch(/^TST-\d{4}-0001$/);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(stockBefore - 3);
  });

  test('lists sales', async () => {
    const response = await call('/sales');
    expect(response.status).toBe(200);
    expect(response.body.data.total).toBeGreaterThanOrEqual(1);
  });
});

describe('Purchases', () => {
  test('creates a purchase and increments stock', async () => {
    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call('/purchases', {
      method: 'POST',
      body: {
        supplierId,
        paidAmount: 100,
        items: [{ productId, quantity: 10, unitCost: 50 }],
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.total).toBe(500);
    expect(response.body.data.balance).toBe(400);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(stockBefore + 10);
  });
});

describe('Dashboard', () => {
  test('aggregates live figures from the database', async () => {
    const response = await call('/dashboard/summary');
    expect(response.status).toBe(200);

    const stats = response.body.data.stats;
    const find = (key: string) => stats.find((stat: any) => stat.key === key)?.value;

    expect(find('totalProducts')).toBeGreaterThanOrEqual(1);
    expect(find('todaySales')).toBe(225);
    expect(find('todayPurchases')).toBe(500);
    expect(find('customerReceivables')).toBe(125);
    expect(find('supplierPayables')).toBe(400);
    expect(find('totalStockValue')).toBeGreaterThan(0);

    expect(response.body.data.hasLiveData).toBe(true);
    expect(response.body.data.recentTransactions.length).toBeGreaterThanOrEqual(2);
    expect(response.body.data.salesTrend.length).toBe(7);
  });
});

describe('Shop profile', () => {
  test('updates the shop profile', async () => {
    const response = await call('/shop', {
      method: 'PUT',
      body: {
        name: 'Renamed Test Shop',
        ownerName: 'Test Owner',
        phone: '03000000000',
        address: 'Test Address',
        city: 'Test City',
        country: 'Pakistan',
        currency: 'PKR',
        categories: ['Grocery', 'Stationery'],
        invoicePrefix: 'TST',
        fiscalYearStartMonth: 1,
      },
    });
    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe('Renamed Test Shop');
    expect(response.body.data.categories).toEqual(['Grocery', 'Stationery']);
  });

  test('rejects an invalid shop profile', async () => {
    const response = await call('/shop', {
      method: 'PUT',
      body: { name: '' },
    });
    expect(response.status).toBe(400);
  });
});

describe('Error handling', () => {
  test('returns a structured 404 for unknown routes', async () => {
    const response = await call('/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});

/* -------------------------------------------------------------------------- */
/* Phase 2                                                                    */
/* -------------------------------------------------------------------------- */

describe('Party updates', () => {
  test('updates a customer', async () => {
    const response = await call(`/customers/${customerId}`, {
      method: 'PUT',
      body: { name: 'Renamed Customer', phone: '03005556666' },
    });
    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe('Renamed Customer');
    expect(response.body.data.phone).toBe('03005556666');
  });

  test('updates a supplier', async () => {
    const response = await call(`/suppliers/${supplierId}`, {
      method: 'PUT',
      body: { name: 'Renamed Supplier' },
    });
    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe('Renamed Supplier');
  });
});

describe('Payments', () => {
  test('rejects a payment without a customer', async () => {
    const response = await call('/payments', {
      method: 'POST',
      body: { direction: 'RECEIVE', amount: 100 },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.details.customerId).toBeDefined();
  });

  test('rejects a payment larger than the outstanding balance', async () => {
    const sales = await call('/sales');
    const sale = sales.body.data.items[0];

    const response = await call('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 999999,
        saleId: sale.id,
        customerId,
      },
    });
    expect(response.status).toBe(409);
    expect(response.body.error.message).toContain('outstanding balance');
  });

  test('records a payment and settles the invoice', async () => {
    const sales = await call('/sales');
    const sale = sales.body.data.items[0];

    const response = await call('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 125,
        saleId: sale.id,
        customerId,
        method: 'CASH',
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.amount).toBe(125);
    expect(response.body.data.number).toMatch(/^PAY-\d{4}-\d{4}$/);
    expect(response.body.data.invoiceNumber).toBe(sale.invoiceNumber);

    // The invoice is now fully paid.
    const updated = await call(`/sales/${sale.id}`);
    expect(updated.body.data.balance).toBe(0);
    expect(updated.body.data.paymentStatus).toBe('PAID');
  });

  test('records the counter amount of a sale as a payment', async () => {
    const sale = await call('/sales', {
      method: 'POST',
      body: {
        customerId,
        paidAmount: 100,
        items: [{ productId, quantity: 2, unitPrice: 50, discount: 0 }],
      },
    });
    expect(sale.status).toBe(201);

    const payments = await call('/payments', { });
    const counterPayment = payments.body.data.items.find(
      (payment: any) => payment.saleId === sale.body.data.id,
    );
    expect(counterPayment).toBeDefined();
    expect(counterPayment.amount).toBe(100);
    expect(counterPayment.method).toBe('CASH');
  });

  test('lists payments', async () => {
    const response = await call('/payments');
    expect(response.status).toBe(200);
    expect(response.body.data.total).toBeGreaterThanOrEqual(1);
    expect(response.body.data.items[0].direction).toBe('RECEIVE');
  });

  test('records a payment to a supplier', async () => {
    const purchases = await call('/purchases');
    const purchase = purchases.body.data.items[0];

    const response = await call('/payments', {
      method: 'POST',
      body: {
        direction: 'PAY',
        amount: 400,
        purchaseId: purchase.id,
        supplierId,
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.direction).toBe('PAY');

    const updated = await call(`/purchases/${purchase.id}`);
    expect(updated.body.data.balance).toBe(0);
    expect(updated.body.data.paymentStatus).toBe('PAID');
  });
});

describe('Stock adjustments', () => {
  test('adds stock and records the movement', async () => {
    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call('/adjustments', {
      method: 'POST',
      body: {
        productId,
        type: 'ADD',
        quantity: 5,
        reason: 'OPENING_STOCK',
        notes: 'Restock correction',
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.number).toMatch(/^ADJ-\d{4}-0001$/);
    expect(response.body.data.balanceAfter).toBe(stockBefore + 5);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(stockBefore + 5);
  });

  test('rejects removing more than the stock on hand', async () => {
    const response = await call('/adjustments', {
      method: 'POST',
      body: { productId, type: 'SUBTRACT', quantity: 99999, reason: 'DAMAGE' },
    });
    expect(response.status).toBe(409);
  });

  test('sets the counted quantity', async () => {
    const response = await call('/adjustments', {
      method: 'POST',
      body: { productId, type: 'SET', quantity: 42, reason: 'RECOUNT' },
    });
    expect(response.status).toBe(201);
    expect(response.body.data.balanceAfter).toBe(42);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(42);
  });

  test('lists adjustments', async () => {
    const response = await call('/adjustments');
    expect(response.status).toBe(200);
    // The rejected SUBTRACT adjustment is never stored, so only the ADD and
    // the SET recount are persisted.
    expect(response.body.data.total).toBeGreaterThanOrEqual(2);
  });
});

describe('Returns', () => {
  test('rejects a return without an invoice', async () => {
    const response = await call('/sale-returns', {
      method: 'POST',
      body: {
        customerId,
        items: [{ productId, quantity: 1, unitPrice: 75 }],
      },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.details.saleId).toBeDefined();
  });

  test('rejects a return without a purchase', async () => {
    const response = await call('/purchase-returns', {
      method: 'POST',
      body: {
        supplierId,
        items: [{ productId, quantity: 1, unitCost: 50 }],
      },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.details.purchaseId).toBeDefined();
  });

  test('rejects returning more goods than were invoiced', async () => {
    const sales = await call('/sales');
    const sale = sales.body.data.items[0];

    const response = await call('/sale-returns', {
      method: 'POST',
      body: {
        saleId: sale.id,
        items: [{ productId, quantity: 99999, unitPrice: 75 }],
      },
    });
    expect(response.status).toBe(409);
    expect(response.body.error.message).toContain('invoiced');
  });

  test('records a sale return and puts the stock back', async () => {
    // A fresh invoice, so the value of the returned goods is known.
    const created = await call('/sales', {
      method: 'POST',
      body: {
        customerId,
        items: [{ productId, quantity: 3, unitPrice: 75, discount: 0 }],
      },
    });
    expect(created.status).toBe(201);

    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call('/sale-returns', {
      method: 'POST',
      body: {
        saleId: created.body.data.id,
        customerId,
        items: [{ productId, quantity: 1, unitPrice: 75 }],
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.number).toMatch(/^RET-\d{4}-0001$/);
    expect(response.body.data.total).toBe(75);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(stockBefore + 1);
  });

  test('a sale return reduces the outstanding invoice balance', async () => {
    // A fresh invoice that is not paid yet, so the return simply lowers what
    // the customer still owes.
    const sale = await call('/sales', {
      method: 'POST',
      body: {
        customerId,
        paidAmount: 0,
        items: [{ productId, quantity: 4, unitPrice: 50, discount: 0 }],
      },
    });
    expect(sale.status).toBe(201);
    expect(sale.body.data.balance).toBe(200);

    const returned = await call('/sale-returns', {
      method: 'POST',
      body: {
        saleId: sale.body.data.id,
        items: [{ productId, quantity: 1, unitPrice: 50 }],
      },
    });
    expect(returned.status).toBe(201);
    expect(returned.body.data.total).toBe(50);

    const updated = await call(`/sales/${sale.body.data.id}`);
    expect(updated.body.data.creditedAmount).toBe(50);
    expect(updated.body.data.balance).toBe(150);
  });

  test('records a purchase return and removes the stock', async () => {
    const purchases = await call('/purchases');
    const purchase = purchases.body.data.items[0];

    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call('/purchase-returns', {
      method: 'POST',
      body: {
        purchaseId: purchase.id,
        supplierId,
        items: [{ productId, quantity: 2, unitCost: 50 }],
      },
    });

    expect(response.status).toBe(201);
    expect(response.body.data.total).toBe(100);

    const after = await call(`/products/${productId}`);
    expect(after.body.data.stockQuantity).toBe(stockBefore - 2);
  });

  test('rejects a return of more goods than are in stock', async () => {
    const purchases = await call('/purchases');
    const purchase = purchases.body.data.items[0];

    const response = await call('/purchase-returns', {
      method: 'POST',
      body: {
        purchaseId: purchase.id,
        supplierId,
        items: [{ productId, quantity: 99999, unitCost: 50 }],
      },
    });
    expect(response.status).toBe(409);
  });

  test('a purchase return reduces the outstanding purchase balance', async () => {
    const purchase = await call('/purchases', {
      method: 'POST',
      body: {
        supplierId,
        paidAmount: 0,
        items: [{ productId, quantity: 4, unitCost: 50 }],
      },
    });
    expect(purchase.status).toBe(201);
    expect(purchase.body.data.balance).toBe(200);

    const returned = await call('/purchase-returns', {
      method: 'POST',
      body: {
        purchaseId: purchase.body.data.id,
        items: [{ productId, quantity: 1, unitCost: 50 }],
      },
    });
    expect(returned.status).toBe(201);

    const updated = await call(`/purchases/${purchase.body.data.id}`);
    expect(updated.body.data.creditedAmount).toBe(50);
    expect(updated.body.data.balance).toBe(150);
  });
});

describe('Ledger', () => {
  test('builds the customer statement of account', async () => {
    const response = await call(`/ledger/customer?partyId=${customerId}`);
    expect(response.status).toBe(200);
    expect(response.body.data.partyType).toBe('CUSTOMER');
    expect(response.body.data.partyName).toBe('Renamed Customer');
    expect(response.body.data.entries.length).toBeGreaterThanOrEqual(2);

    // The running balance of the last entry equals the closing balance.
    const entries = response.body.data.entries;
    const last = entries[entries.length - 1];
    expect(last.balance).toBe(response.body.data.closingBalance);
  });

  test('builds the supplier statement of account', async () => {
    const response = await call(`/ledger/supplier?partyId=${supplierId}`);
    expect(response.status).toBe(200);
    expect(response.body.data.partyType).toBe('SUPPLIER');
    expect(response.body.data.entries.length).toBeGreaterThanOrEqual(2);
  });

  test('rejects a ledger request without a party', async () => {
    const response = await call('/ledger/customer');
    expect(response.status).toBe(400);
  });
});

describe('Reports', () => {
  test('returns the sales report as JSON', async () => {
    const response = await call('/reports?type=SALES');
    expect(response.status).toBe(200);
    expect(response.body.data.title).toBe('Sales Report');
    expect(response.body.data.rows.length).toBeGreaterThanOrEqual(1);
    expect(response.body.data.columns).toContain('Invoice');
  });

  test('returns the inventory report', async () => {
    const response = await call('/reports?type=INVENTORY');
    expect(response.status).toBe(200);
    expect(response.body.data.title).toBe('Inventory Report');
    expect(response.body.data.totals.count).toBeGreaterThanOrEqual(1);
  });

  test('exports the sales report as an Excel workbook', async () => {
    const response = await fetch(`${baseUrl}/reports?type=SALES&format=xlsx`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('spreadsheetml');
    const buffer = Buffer.from(await response.arrayBuffer());
    // A .xlsx file is a ZIP archive, so it starts with "PK".
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    expect(buffer.length).toBeGreaterThan(1000);
  });

  test('exports the sales report as a PDF document', async () => {
    const response = await fetch(`${baseUrl}/reports?type=SALES&format=pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    const buffer = Buffer.from(await response.arrayBuffer());
    expect(buffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(1000);
  });

  test('rejects an unknown report type', async () => {
    const response = await call('/reports?type=UNKNOWN');
    expect(response.status).toBe(400);
  });
});

describe('Phase 1 - units, average cost and cancellation', () => {
  test('a packed sale takes the pieces out of the stock', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-CARTON',
        name: 'Packed Soda',
        unit: 'PIECE',
        packSize: 24,
        packUnit: 'CARTON',
        purchasePrice: 10,
        salePrice: 15,
        stockQuantity: 48,
        reorderLevel: 0,
      },
    });
    expect(product.status).toBe(201);
    const id = product.body.data.id;

    const sale = await call<{ data: { items: { pieceQuantity: number; unitLabel: string }[] } }>(
      '/sales',
      {
        method: 'POST',
        body: {
          items: [{ productId: id, quantity: 2, unitLabel: 'CARTON', unitPrice: 300 }],
        },
      },
    );
    expect(sale.status).toBe(201);
    expect(sale.body.data.items[0]!.pieceQuantity).toBe(48);
    expect(sale.body.data.items[0]!.unitLabel).toBe('CARTON');

    const after = await call<{ data: { stockQuantity: number } }>(`/products/${id}`);
    expect(after.body.data.stockQuantity).toBe(0);
  });

  test('a packed purchase adds the pieces to the stock', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-DOZEN',
        name: 'Packed Eggs',
        unit: 'PIECE',
        packSize: 12,
        packUnit: 'DOZEN',
        purchasePrice: 5,
        salePrice: 8,
        stockQuantity: 0,
        reorderLevel: 0,
      },
    });
    expect(product.status).toBe(201);
    const id = product.body.data.id;

    const purchase = await call('/purchases', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 3, unitLabel: 'DOZEN', unitCost: 60 }] },
    });
    expect(purchase.status).toBe(201);

    const after = await call<{ data: { stockQuantity: number } }>(`/products/${id}`);
    expect(after.body.data.stockQuantity).toBe(36);
  });

  test('a purchase moves the average cost of the product', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-AVG',
        name: 'Average Cost Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    expect(product.status).toBe(201);
    const id = product.body.data.id;

    const first = await call<{ data: { avgCost: number } }>(`/products/${id}`);
    expect(first.body.data.avgCost).toBe(10);

    const purchase = await call('/purchases', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 10, unitCost: 20 }] },
    });
    expect(purchase.status).toBe(201);

    const after = await call<{ data: { avgCost: number; stockQuantity: number } }>(`/products/${id}`);
    expect(after.body.data.avgCost).toBe(15);
    expect(after.body.data.stockQuantity).toBe(20);
  });

  test('a sale remembers the cost of one piece on the invoice line', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-SNAPSHOT',
        name: 'Snapshot Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 5,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 2, unitPrice: 20 }] },
    });
    expect(sale.status).toBe(201);

    const detail = await call<{ data: { items: { unitCost: number }[] } }>(`/sales/${sale.body.data.id}`);
    expect(detail.body.data.items[0]!.unitCost).toBe(10);
  });

  test('a cancelled invoice gives the stock back and is kept in the book', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-CANCEL',
        name: 'Cancelled Invoice Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { paidAmount: 20, items: [{ productId: id, quantity: 3, unitPrice: 20 }] },
    });
    expect(sale.status).toBe(201);

    const afterSale = await call<{ data: { stockQuantity: number } }>(`/products/${id}`);
    expect(afterSale.body.data.stockQuantity).toBe(7);

    const cancelled = await call<{ data: { status: string; balance: number; cancelReason: string } }>(
      `/sales/${sale.body.data.id}/cancel`,
      { method: 'POST', body: { reason: 'customer changed their mind' } },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect(cancelled.body.data.balance).toBe(0);
    expect(cancelled.body.data.cancelReason).toBe('customer changed their mind');

    const afterCancel = await call<{ data: { stockQuantity: number } }>(`/products/${id}`);
    expect(afterCancel.body.data.stockQuantity).toBe(10);

    const list = await call<{ data: { items: { id: string; cancelledAt: string | null }[] } }>('/sales');
    const found = list.body.data.items.find((item) => item.id === sale.body.data.id);
    expect(found).toBeDefined();
    expect(found!.cancelledAt).toBeTruthy();
  });

  test('the payment of a cancelled invoice is reversed, not deleted', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-PAYMENT',
        name: 'Payment Reversal Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { paidAmount: 40, items: [{ productId: id, quantity: 2, unitPrice: 20 }] },
    });

    await call(`/sales/${sale.body.data.id}/cancel`, { method: 'POST', body: { reason: 'test' } });

    const payments = await call<{
      data: { items: { reversedAt: string | null; reversalReason: string | null }[] };
    }>('/payments?pageSize=50');
    const payment = payments.body.data.items.find(
      (item) => item.reversedAt !== null && item.reversalReason === 'test',
    );
    expect(payment).toBeDefined();
  });

  test('an invoice cannot be cancelled twice', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-TWICE',
        name: 'Twice Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 5,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 1, unitPrice: 20 }] },
    });

    const first = await call(`/sales/${sale.body.data.id}/cancel`, { method: 'POST', body: {} });
    expect(first.status).toBe(200);

    const second = await call(`/sales/${sale.body.data.id}/cancel`, { method: 'POST', body: {} });
    expect(second.status).toBe(409);
  });

  test('a cancelled purchase takes the stock out again', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-PURCHASE-CANCEL',
        name: 'Purchase Cancel Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 0,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const purchase = await call<{ data: { id: string } }>('/purchases', {
      method: 'POST',
      body: { paidAmount: 30, items: [{ productId: id, quantity: 3, unitCost: 10 }] },
    });
    expect(purchase.status).toBe(201);

    const afterPurchase = await call<{ data: { stockQuantity: number } }>(`/products/${id}`);
    expect(afterPurchase.body.data.stockQuantity).toBe(3);

    const cancelled = await call<{ data: { status: string; balance: number } }>(
      `/purchases/${purchase.body.data.id}/cancel`,
      { method: 'POST', body: { reason: 'wrong delivery' } },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.balance).toBe(0);

    const afterCancel = await call<{ data: { stockQuantity: number } }>(`/products/${id}`);
    expect(afterCancel.body.data.stockQuantity).toBe(0);
  });

  test('a cancelled invoice is left out of the totals', async () => {
    const before = await call<{ data: { stats: { key: string; value: number }[] } }>(
      '/dashboard/summary',
    );
    const salesBefore = before.body.data.stats.find((stat) => stat.key === 'todaySales')?.value ?? 0;

    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-TOTALS',
        name: 'Totals Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { total: number } }>('/sales', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 2, unitPrice: 20 }] },
    });
    expect(sale.status).toBe(201);

    const during = await call<{ data: { stats: { key: string; value: number }[] } }>(
      '/dashboard/summary',
    );
    const salesDuring = during.body.data.stats.find((stat) => stat.key === 'todaySales')?.value ?? 0;
    expect(salesDuring).toBe(salesBefore + 40);

    await call(`/sales/${sale.body.data.id}/cancel`, { method: 'POST', body: { reason: 'test' } });

    const after = await call<{ data: { stats: { key: string; value: number }[] } }>(
      '/dashboard/summary',
    );
    const salesAfter = after.body.data.stats.find((stat) => stat.key === 'todaySales')?.value ?? 0;
    expect(salesAfter).toBe(salesBefore);
  });

  test('a stock addition moves the average cost with the given cost of a piece', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-ADJ-COST',
        name: 'Adjustment Cost Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    // 10 pieces at 10 plus 10 pieces at 20 makes an average of 15.
    const response = await call('/adjustments', {
      method: 'POST',
      body: {
        productId: id,
        type: 'ADD',
        quantity: 10,
        reason: 'OPENING_STOCK',
        unitCost: 20,
      },
    });
    expect(response.status).toBe(201);

    const after = await call<{ data: { avgCost: number; stockQuantity: number } }>(`/products/${id}`);
    expect(after.body.data.stockQuantity).toBe(20);
    expect(after.body.data.avgCost).toBe(15);
  });

  test('a stock subtraction keeps the average cost of what stays', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-ADJ-SUB',
        name: 'Adjustment Subtraction Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 20,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const response = await call('/adjustments', {
      method: 'POST',
      body: { productId: id, type: 'SUBTRACT', quantity: 5, reason: 'DAMAGE' },
    });
    expect(response.status).toBe(201);

    const after = await call<{ data: { avgCost: number; stockQuantity: number } }>(`/products/${id}`);
    expect(after.body.data.stockQuantity).toBe(15);
    expect(after.body.data.avgCost).toBe(10);
  });

  test('a recount keeps the average cost and clears it when the stock is empty', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-ADJ-SET',
        name: 'Adjustment Recount Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const recounted = await call('/adjustments', {
      method: 'POST',
      body: { productId: id, type: 'SET', quantity: 8, reason: 'RECOUNT' },
    });
    expect(recounted.status).toBe(201);

    const afterSet = await call<{ data: { avgCost: number; stockQuantity: number } }>(`/products/${id}`);
    expect(afterSet.body.data.stockQuantity).toBe(8);
    expect(afterSet.body.data.avgCost).toBe(10);

    await call('/adjustments', {
      method: 'POST',
      body: { productId: id, type: 'SET', quantity: 0, reason: 'RECOUNT' },
    });

    const afterEmpty = await call<{ data: { avgCost: number } }>(`/products/${id}`);
    expect(afterEmpty.body.data.avgCost).toBe(0);
  });

  test('a returned sale brings the goods back at their cost, not at the sale price', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-RETURN-COST',
        name: 'Return Cost Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 50,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 2, unitPrice: 50 }] },
    });
    expect(sale.status).toBe(201);

    const afterSale = await call<{ data: { avgCost: number; stockQuantity: number } }>(
      `/products/${id}`,
    );
    expect(afterSale.body.data.stockQuantity).toBe(8);
    expect(afterSale.body.data.avgCost).toBe(10);

    const returned = await call('/sale-returns', {
      method: 'POST',
      body: { saleId: sale.body.data.id, items: [{ productId: id, quantity: 1, unitPrice: 50 }] },
    });
    expect(returned.status).toBe(201);

    // The goods come back with their cost of 10, so the average cost stays 10.
    const afterReturn = await call<{ data: { avgCost: number; stockQuantity: number } }>(
      `/products/${id}`,
    );
    expect(afterReturn.body.data.stockQuantity).toBe(9);
    expect(afterReturn.body.data.avgCost).toBe(10);
  });

  test('a cancelled invoice brings the goods back at their cost', async () => {
    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-CANCEL-COST',
        name: 'Cancel Cost Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 50,
        stockQuantity: 10,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 2, unitPrice: 50 }] },
    });

    await call(`/sales/${sale.body.data.id}/cancel`, { method: 'POST', body: { reason: 'test' } });

    const after = await call<{ data: { avgCost: number; stockQuantity: number } }>(`/products/${id}`);
    expect(after.body.data.stockQuantity).toBe(10);
    expect(after.body.data.avgCost).toBe(10);
  });

  test('a cashier may not cancel an invoice', async () => {
    const email = `cashier-${randomUUID().slice(0, 8)}@wholesale.test`;
    await prisma.user.create({
      data: {
        name: 'Phase 1 Cashier',
        email,
        passwordHash: await bcrypt.hash('CashierPass123!', 12),
        role: 'CASHIER',
      },
    });

    const login = await call<{ data: { token: string } }>('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password: 'CashierPass123!' },
    });
    expect(login.status).toBe(200);
    const cashierToken = login.body.data.token;

    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH1-ROLE',
        name: 'Role Product',
        unit: 'PIECE',
        purchasePrice: 10,
        salePrice: 20,
        stockQuantity: 5,
        reorderLevel: 0,
      },
    });
    const id = product.body.data.id;

    const sale = await call<{ data: { id: string } }>('/sales', {
      method: 'POST',
      body: { items: [{ productId: id, quantity: 1, unitPrice: 20 }] },
    });

    const response = await call(`/sales/${sale.body.data.id}/cancel`, {
      method: 'POST',
      body: {},
      token: cashierToken,
    });
    expect(response.status).toBe(403);
  });
});

describe('Phase 2 settlement', () => {
  // Every test of this block works on its own customer, supplier and product,
  // so the numbers of the block do not depend on the other tests.
  let ownCustomerId = '';
  let ownSupplierId = '';
  let ownProductId = '';

  beforeAll(async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Settlement Customer', phone: '03007778888', openingBalance: 100 },
    });
    ownCustomerId = customer.body.data.id;

    const supplier = await call<{ data: { id: string } }>('/suppliers', {
      method: 'POST',
      body: { name: 'Settlement Supplier', phone: '03009990000', openingBalance: 50 },
    });
    ownSupplierId = supplier.body.data.id;

    const product = await call<{ data: { id: string } }>('/products', {
      method: 'POST',
      body: {
        sku: 'PH2-SETTLE',
        name: 'Settlement Product',
        unit: 'PIECE',
        purchasePrice: 20,
        salePrice: 40,
        stockQuantity: 200,
        reorderLevel: 0,
      },
    });
    ownProductId = product.body.data.id;
  });

  /** The balance of a customer as it is stored in the customer row. */
  async function storedCustomerBalance(id: string): Promise<number> {
    const customers = await call<{ data: { id: string; balance: number }[] }>('/customers');
    const found = customers.body.data.find((entry) => entry.id === id);
    return found?.balance ?? 0;
  }

  /** The balance of a supplier as it is stored in the supplier row. */
  async function storedSupplierBalance(id: string): Promise<number> {
    const suppliers = await call<{ data: { id: string; balance: number }[] }>('/suppliers');
    const found = suppliers.body.data.find((entry) => entry.id === id);
    return found?.balance ?? 0;
  }

  /** The balance of a customer, worked out from the open invoices. */
  async function derivedCustomerBalance(id: string): Promise<number> {
    const customer = await prisma.customer.findUnique({ where: { id } });
    const grouped = await prisma.sale.aggregate({
      where: { customerId: id, status: 'COMPLETED' },
      _sum: { balance: true },
    });
    return Number(customer?.openingBalance ?? 0) + Number(grouped._sum.balance ?? 0);
  }

  /** The balance of a supplier, worked out from the open bills. */
  async function derivedSupplierBalance(id: string): Promise<number> {
    const supplier = await prisma.supplier.findUnique({ where: { id } });
    const grouped = await prisma.purchase.aggregate({
      where: { supplierId: id, status: 'COMPLETED' },
      _sum: { balance: true },
    });
    return Number(supplier?.openingBalance ?? 0) + Number(grouped._sum.balance ?? 0);
  }

  async function makeSale(customer: string, quantity = 1, unitPrice = 40): Promise<any> {
    const response = await call<{ data: { id: string; total: number; balance: number } }>('/sales', {
      method: 'POST',
      body: {
        customerId: customer,
        items: [{ productId: ownProductId, quantity, unitPrice, discount: 0 }],
      },
    });
    expect(response.status).toBe(201);
    return response.body.data;
  }

  async function makePurchase(supplier: string, quantity = 1, unitCost = 20): Promise<any> {
    const response = await call<{ data: { id: string; total: number; balance: number } }>(
      '/purchases',
      {
        method: 'POST',
        body: {
          supplierId: supplier,
          items: [{ productId: ownProductId, quantity, unitCost }],
        },
      },
    );
    expect(response.status).toBe(201);
    return response.body.data;
  }

  test('spreads one payment over two invoices', async () => {
    const first = await makeSale(ownCustomerId, 2, 40);
    const second = await makeSale(ownCustomerId, 1, 40);

    const response = await call<{ data: { allocatedAmount: number; allocations: any[] } }>(
      '/payments',
      {
        method: 'POST',
        body: {
          direction: 'RECEIVE',
          amount: 100,
          method: 'CASH',
          customerId: ownCustomerId,
          allocations: [
            { saleId: first.id, amount: 60 },
            { saleId: second.id, amount: 40 },
          ],
        },
      },
    );

    expect(response.status).toBe(201);
    expect(response.body.data.allocatedAmount).toBe(100);
    expect(response.body.data.allocations).toHaveLength(2);

    const firstAfter = await call(`/sales/${first.id}`);
    expect(firstAfter.body.data.balance).toBe(first.total - 60);
    const secondAfter = await call(`/sales/${second.id}`);
    expect(secondAfter.body.data.balance).toBe(0);
  });

  test('keeps an advance as money that is not applied yet', async () => {
    // The test uses a customer of its own, so the invoices of the other
    // tests of this block cannot change the numbers.
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Advance Customer PH2', openingBalance: 0 },
    });
    const customerId = customer.body.data.id;

    const advance = await call<{ data: { id: string; allocatedAmount: number; unallocatedAmount: number } }>(
      '/payments',
      {
        method: 'POST',
        body: {
          direction: 'RECEIVE',
          amount: 500,
          method: 'CASH',
          customerId,
        },
      },
    );

    expect(advance.status).toBe(201);
    expect(advance.body.data.allocatedAmount).toBe(0);
    expect(advance.body.data.unallocatedAmount).toBe(500);

    // The advance does not change what the customer owes yet.
    const before = await storedCustomerBalance(customerId);
    expect(before).toBe(await derivedCustomerBalance(customerId));

    const sale = await makeSale(customerId, 3, 40);

    // The advance goes on the oldest invoice that is still open by itself,
    // so the invoice is paid and the rest of the money stays an advance.
    const applied = await call<{ data: { allocatedAmount: number; unallocatedAmount: number } }>(
      `/payments/${advance.body.data.id}`,
    );
    expect(applied.status).toBe(200);
    expect(applied.body.data.allocatedAmount).toBe(120);
    expect(applied.body.data.unallocatedAmount).toBe(380);

    const after = await call(`/sales/${sale.id}`);
    expect(after.body.data.balance).toBe(0);

    // The customer owes nothing more than what the invoices say.
    const balance = await storedCustomerBalance(customerId);
    expect(balance).toBe(await derivedCustomerBalance(customerId));
  });

  test('refuses to allocate more than the payment holds', async () => {
    const sale = await makeSale(ownCustomerId, 1, 40);
    const advance = await call<{ data: { id: string } }>('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 50,
        method: 'CASH',
        customerId: ownCustomerId,
      },
    });

    const response = await call(`/payments/${advance.body.data.id}/allocate`, {
      method: 'POST',
      body: { allocations: [{ saleId: sale.id, amount: 80 }] },
    });
    expect(response.status).toBe(409);
    expect(response.body.error.message).toContain('still free');
  });

  test('lists the invoices that still have money owed on them', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Open Invoice Customer', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    const open = await makeSale(id, 2, 40);
    await call('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 80,
        method: 'CASH',
        customerId: id,
        saleId: open.id,
      },
    });

    const response = await call<{ data: any[] }>(
      `/payments/open-invoices?customerId=${id}&direction=RECEIVE`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(0);
  });

  test('shows an open invoice with the money that is still owed', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Open Invoice Customer Two', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    const sale = await makeSale(id, 2, 40);

    const response = await call<{ data: any[] }>(
      `/payments/open-invoices?customerId=${id}&direction=RECEIVE`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].id).toBe(sale.id);
    expect(response.body.data[0].balance).toBe(sale.total);
  });

  test('reversing a payment opens the invoice again', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Reversal Customer', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    const sale = await makeSale(id, 2, 40);
    const payment = await call<{ data: { id: string } }>('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 80,
        method: 'CASH',
        customerId: id,
        saleId: sale.id,
      },
    });

    const balanceAfterPayment = await storedCustomerBalance(id);

    const response = await call(`/payments/${payment.body.data.id}`, { method: 'DELETE' });
    expect(response.status).toBe(204);

    // The payment is kept, only the money it settled is given back.
    const kept = await call(`/payments/${payment.body.data.id}`);
    expect(kept.status).toBe(200);
    expect(kept.body.data.reversedAt).not.toBeNull();

    const after = await call(`/sales/${sale.id}`);
    expect(after.body.data.balance).toBe(sale.total);
    expect(after.body.data.paymentStatus).toBe('UNPAID');

    expect(await storedCustomerBalance(id)).toBe(balanceAfterPayment + 80);
    expect(await storedCustomerBalance(id)).toBe(await derivedCustomerBalance(id));
  });

  test('a cashier may not reverse a payment', async () => {
    const email = `cashier-${randomUUID().slice(0, 8)}@wholesale.test`;
    await prisma.user.create({
      data: {
        name: 'Phase 2 Cashier',
        email,
        passwordHash: await bcrypt.hash('CashierPass123!', 12),
        role: 'CASHIER',
      },
    });

    const login = await call<{ data: { token: string } }>('/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password: 'CashierPass123!' },
    });
    const cashierToken = login.body.data.token;

    const payment = await call<{ data: { id: string } }>('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 10,
        method: 'CASH',
        customerId: ownCustomerId,
      },
    });

    const response = await call(`/payments/${payment.body.data.id}`, {
      method: 'DELETE',
      token: cashierToken,
    });
    expect(response.status).toBe(403);
  });

  test('cancelling an invoice gives the money back', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Cancel Customer', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    const sale = await makeSale(id, 2, 40);
    const payment = await call<{ data: { id: string } }>('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 80,
        method: 'CASH',
        customerId: id,
        saleId: sale.id,
      },
    });

    const response = await call(`/sales/${sale.id}/cancel`, {
      method: 'POST',
      body: { reason: 'test' },
    });
    expect(response.status).toBe(200);

    const kept = await call(`/payments/${payment.body.data.id}`);
    expect(kept.body.data.reversedAt).not.toBeNull();

    expect(await storedCustomerBalance(id)).toBe(0);
    expect(await storedCustomerBalance(id)).toBe(await derivedCustomerBalance(id));
  });

  test('a return lowers the balance of the customer', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Return Customer', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    const sale = await makeSale(id, 2, 40);
    const before = await storedCustomerBalance(id);
    expect(before).toBe(sale.total);

    const response = await call('/sale-returns', {
      method: 'POST',
      body: {
        saleId: sale.id,
        customerId: id,
        items: [{ productId: ownProductId, quantity: 1, unitPrice: 40 }],
      },
    });
    expect(response.status).toBe(201);

    const after = await storedCustomerBalance(id);
    expect(after).toBeLessThan(before);
    expect(after).toBe(await derivedCustomerBalance(id));
  });

  test('a purchase and a purchase return move the balance of the supplier', async () => {
    const supplier = await call<{ data: { id: string } }>('/suppliers', {
      method: 'POST',
      body: { name: 'Return Supplier', openingBalance: 0 },
    });
    const id = supplier.body.data.id;

    const purchase = await makePurchase(id, 2, 20);
    expect(await storedSupplierBalance(id)).toBe(purchase.total);

    const response = await call('/purchase-returns', {
      method: 'POST',
      body: {
        purchaseId: purchase.id,
        supplierId: id,
        items: [{ productId: ownProductId, quantity: 1, unitCost: 20 }],
      },
    });
    expect(response.status).toBe(201);

    const after = await storedSupplierBalance(id);
    expect(after).toBeLessThan(purchase.total);
    expect(after).toBe(await derivedSupplierBalance(id));
  });

  test('the closing balance of the ledger is the balance of the khata', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Ledger Customer', openingBalance: 250 },
    });
    const id = customer.body.data.id;

    const sale = await makeSale(id, 2, 40);
    await call('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 30,
        method: 'CASH',
        customerId: id,
        saleId: sale.id,
      },
    });

    const ledger = await call<{ data: { closingBalance: number } }>(
      `/ledger/customer?partyId=${id}`,
    );
    expect(ledger.status).toBe(200);
    expect(ledger.body.data.closingBalance).toBe(await storedCustomerBalance(id));
  });

  test('the ledger can be narrowed down to one kind of entry', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Filter Customer', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    const sale = await makeSale(id, 1, 40);
    await call('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 15,
        method: 'CASH',
        customerId: id,
        saleId: sale.id,
      },
    });

    const response = await call<{ data: { entries: any[] } }>(
      `/ledger/customer?partyId=${id}&entryType=PAYMENT`,
    );
    expect(response.status).toBe(200);
    expect(response.body.data.entries.length).toBeGreaterThan(0);
    for (const entry of response.body.data.entries) {
      expect(entry.type).toBe('PAYMENT');
    }
  });

  test('an advance that is not applied does not show in the ledger', async () => {
    const customer = await call<{ data: { id: string } }>('/customers', {
      method: 'POST',
      body: { name: 'Advance Customer', openingBalance: 0 },
    });
    const id = customer.body.data.id;

    await call('/payments', {
      method: 'POST',
      body: {
        direction: 'RECEIVE',
        amount: 500,
        method: 'CASH',
        customerId: id,
      },
    });

    const ledger = await call<{ data: { closingBalance: number; entries: any[] } }>(
      `/ledger/customer?partyId=${id}`,
    );
    expect(ledger.status).toBe(200);
    expect(ledger.body.data.closingBalance).toBe(0);
    expect(ledger.body.data.entries).toHaveLength(0);
  });
});
