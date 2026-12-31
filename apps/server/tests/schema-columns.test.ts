/**
 * Tests for the schema comparison that detects columns the database is
 * missing (Prisma error P2022).
 */
import { describe, expect, test } from 'bun:test';
import { modelsAndFieldsFromSchema } from '../src/lib/prisma-schema.js';

describe('column comparison', () => {
  test('reads the columns of the models', () => {
    const models = modelsAndFieldsFromSchema('prisma/schema.prisma');

    expect(models.get('Sale')?.has('creditedAmount')).toBe(true);
    expect(models.get('Purchase')?.has('creditedAmount')).toBe(true);
    expect(models.get('StockMovement')?.has('balanceAfter')).toBe(true);
  });

  test('does not treat a relation as a column', () => {
    const models = modelsAndFieldsFromSchema('prisma/schema.prisma');

    // "movements StockMovement[]" is a relation, not a column of "Product".
    expect(models.get('Product')?.has('movements')).toBe(false);
    expect(models.get('User')?.has('sales')).toBe(false);
    expect(models.get('Sale')?.has('customer')).toBe(false);
    expect(models.get('Sale')?.has('items')).toBe(false);
  });
});
