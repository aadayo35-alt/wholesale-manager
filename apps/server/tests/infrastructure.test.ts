/**
 * Infrastructure test suite.
 *
 * Covers the delivery and protection layers of the API: compression
 * (Brotli / gzip), the session cookie flags, rate limiting and the bot
 * filter.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';

const TEST_EMAIL = `infra-${randomUUID().slice(0, 8)}@wholesale.test`;
const TEST_PASSWORD = 'TestPass123!';

const prisma = new PrismaClient();

/** SKUs of the products created only for the compression tests. */
const TEST_SKUS = Array.from({ length: 40 }, (_, index) => `INFRA-${String(index).padStart(3, '0')}`);

let server: Server | null = null;
let baseUrl = '';
let token = '';

beforeAll(async () => {
  const app = createApp();
  server = createServer(app);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;

  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  await prisma.user.create({
    data: {
      name: 'Infrastructure Tester',
      email: TEST_EMAIL,
      passwordHash: await bcrypt.hash(TEST_PASSWORD, 12),
      role: 'OWNER',
    },
  });

  const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
  });
  const loginBody = (await login.json()) as { data: { token: string } };
  token = loginBody.data.token;
});

afterAll(async () => {
  await prisma.session.deleteMany({ where: { user: { email: TEST_EMAIL } } });
  await prisma.user.deleteMany({ where: { email: TEST_EMAIL } });
  await prisma.product.deleteMany({ where: { sku: { in: TEST_SKUS } } });
  await prisma.$disconnect();
  server?.close();
});

/**
 * The inventory report returns one row per product. With enough products the
 * JSON payload is larger than the compression threshold, which is what the
 * compression tests need.
 *
 * Only products created by this suite are used, and they are removed again in
 * `afterAll`, so the other test file is not affected.
 */
async function ensureLargePayload(): Promise<void> {
  const existing = await prisma.product.count({ where: { sku: { in: TEST_SKUS } } });
  if (existing >= TEST_SKUS.length) return;

  for (let index = 0; index < TEST_SKUS.length; index += 1) {
    const sku = TEST_SKUS[index]!;
    const alreadyThere = await prisma.product.findUnique({ where: { sku } });
    if (alreadyThere) continue;

    await prisma.product.create({
      data: {
        sku,
        name: `Infrastructure Test Product ${index}`,
        unit: 'PIECE',
        purchasePrice: 100,
        salePrice: 150,
        stockQuantity: index,
        reorderLevel: 5,
        isActive: true,
      },
    });
  }
}

describe('Compression', () => {
  test('serves Brotli when the client accepts it', async () => {
    await ensureLargePayload();

    const response = await fetch(`${baseUrl}/api/v1/reports?type=INVENTORY`, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Encoding': 'br' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBe('br');
  });

  test('serves gzip when the client only accepts gzip', async () => {
    await ensureLargePayload();

    const response = await fetch(`${baseUrl}/api/v1/reports?type=INVENTORY`, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Encoding': 'gzip' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBe('gzip');
  });

  test('does not compress a small response', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'Accept-Encoding': 'br, gzip' },
    });

    expect(response.status).toBe(200);
    // The health payload is below the compression threshold, so it is sent
    // as plain text.
    expect(response.headers.get('content-encoding')).toBeNull();
  });
});

describe('Bot protection', () => {
  test('rejects a known crawler', async () => {
    const response = await fetch(`${baseUrl}/api/v1/products`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
    });

    expect(response.status).toBe(403);
  });

  test('rejects a scanner', async () => {
    const response = await fetch(`${baseUrl}/api/v1/products`, {
      headers: { 'User-Agent': 'sqlmap/1.7' },
    });

    expect(response.status).toBe(403);
  });

  test('allows a normal browser', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0' },
    });

    expect(response.status).toBe(200);
  });

  test('allows the health endpoint even for a crawler', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { 'User-Agent': 'Googlebot/2.1' },
    });

    expect(response.status).toBe(200);
  });
});

describe('Rate limiting', () => {
  test('answers with the standard rate limit headers', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get('ratelimit')).toContain('limit=300');
  });
});

describe('Session cookie', () => {
  test('sets a httpOnly, same-site cookie on sign in', async () => {
    const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    });

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
  });

  test('clears the cookie on sign out with the same attributes', async () => {
    const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
  });
});

describe('Security headers', () => {
  test('does not advertise the server framework', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);

    expect(response.headers.get('x-powered-by')).toBeNull();
  });

  test('sets the helmet headers', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);

    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
