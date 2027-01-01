/**
 * Tests of the guard that keeps the tests away from the database of the shop.
 *
 * These tests do not need a database: they only look at the connection
 * strings and at the answers a client gives. The behaviour of the guard
 * itself is therefore checked everywhere, also on a machine without
 * PostgreSQL.
 */
import { describe, expect, test } from 'bun:test';
import {
  assertConnectedTestDatabase,
  assertSafeDatabaseUrl,
  assertTestDatabaseUrl,
  databaseNameFromUrl,
  isTestDatabaseName,
  isTestDatabaseUrl,
  isTemporaryDatabaseName,
  resolveTestDatabaseUrl,
} from '../src/lib/test-database.cjs';

const SHOP_URL = 'postgresql://postgres:secret@localhost:5432/wholesale_manager?schema=public';
const TEST_URL = 'postgresql://postgres:secret@localhost:5432/wholesale_manager_test?schema=public';
const TEMPORARY_URL =
  'postgresql://postgres:secret@localhost:5432/wm_backup_check_20270101_1200?schema=public';

describe('the name of the database in a connection string', () => {
  test('is read from the path', () => {
    expect(databaseNameFromUrl(SHOP_URL)).toBe('wholesale_manager');
    expect(databaseNameFromUrl(TEST_URL)).toBe('wholesale_manager_test');
  });

  test('is empty when the string has no path', () => {
    expect(databaseNameFromUrl('not-a-url')).toBe('');
  });
});

describe('the test database name', () => {
  test('is recognised by its suffix', () => {
    expect(isTestDatabaseName('wholesale_manager_test')).toBe(true);
    expect(isTestDatabaseName('wholesale_manager')).toBe(false);
  });

  test('is recognised in a connection string', () => {
    expect(isTestDatabaseUrl(TEST_URL)).toBe(true);
    expect(isTestDatabaseUrl(SHOP_URL)).toBe(false);
  });
});

describe('the URL of the test database', () => {
  test('is the URL of the shop with the suffix added', () => {
    expect(resolveTestDatabaseUrl(SHOP_URL)).toBe(TEST_URL);
  });

  test('keeps a URL that already points at a test database', () => {
    expect(resolveTestDatabaseUrl(TEST_URL)).toBe(TEST_URL);
  });

  test('keeps the query of the connection string', () => {
    expect(resolveTestDatabaseUrl(SHOP_URL)).toContain('?schema=public');
  });
});

describe('the refusal of a wrong URL', () => {
  test('accepts a test database', () => {
    expect(() => assertTestDatabaseUrl(TEST_URL)).not.toThrow();
  });

  test('refuses the database of the shop', () => {
    expect(() => assertTestDatabaseUrl(SHOP_URL)).toThrow(/Refusing to touch the database/);
  });

  test('refuses the temporary database of the backup engine', () => {
    expect(() => assertTestDatabaseUrl(TEMPORARY_URL)).toThrow(/Refusing to touch the database/);
  });
});

describe('the temporary databases of the backup engine', () => {
  test('are recognised by their prefix', () => {
    expect(isTemporaryDatabaseName('wm_backup_check_20270101_1200')).toBe(true);
    expect(isTemporaryDatabaseName('wholesale_manager')).toBe(false);
  });

  test('are allowed next to the test databases', () => {
    expect(() => assertSafeDatabaseUrl(TEMPORARY_URL)).not.toThrow();
    expect(() => assertSafeDatabaseUrl(TEST_URL)).not.toThrow();
  });

  test('do not open the database of the shop', () => {
    expect(() => assertSafeDatabaseUrl(SHOP_URL)).toThrow(/Refusing to touch the database/);
  });
});

describe('the refusal of a wrong connection', () => {
  test('accepts a client connected to a test database', async () => {
    const client = { $queryRawUnsafe: async () => [{ name: 'wholesale_manager_test' }] };
    expect(await assertConnectedTestDatabase(client)).toBe('wholesale_manager_test');
  });

  test('refuses a client connected to the database of the shop', async () => {
    const client = { $queryRawUnsafe: async () => [{ name: 'wholesale_manager' }] };
    await expect(assertConnectedTestDatabase(client)).rejects.toThrow(/Refusing to write/);
  });
});
