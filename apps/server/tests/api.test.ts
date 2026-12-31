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
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.auth !== false && token) headers.Authorization = `Bearer ${token}`;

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
    const sales = await call('/sales');
    const sale = sales.body.data.items[0];

    const before = await call(`/products/${productId}`);
    const stockBefore = before.body.data.stockQuantity;

    const response = await call('/sale-returns', {
      method: 'POST',
      body: {
        saleId: sale.id,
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
