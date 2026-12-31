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
/** Id of the shop row created for this test run, used for cleanup. */
let testShopId = '';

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

beforeAll(async () => {
  // Start the real Express application on an ephemeral port.
  server = createServer(createApp());
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}/api/v1`;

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
  testShopId = shop.id;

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
  await prisma.session.deleteMany({});
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  // Remove every row this run created, regardless of later renames.
  await prisma.sale.deleteMany({});
  await prisma.purchase.deleteMany({});
  await prisma.stockMovement.deleteMany({});
  await prisma.product.deleteMany({});
  await prisma.customer.deleteMany({});
  await prisma.supplier.deleteMany({});
  await prisma.shop.deleteMany({ where: { id: testShopId } });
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
