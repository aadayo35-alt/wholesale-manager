/**
 * Tests for the schema comparison used to detect an outdated Prisma Client.
 */
import { describe, expect, test } from 'bun:test';
import { findMissing, modelsAndFieldsFromSchema } from '../src/lib/prisma-schema.js';

describe('schema comparison', () => {
  test('reads the models and their fields', () => {
    const models = modelsAndFieldsFromSchema('prisma/schema.prisma');

    expect(models.has('Sale')).toBe(true);
    expect(models.get('Sale')?.has('invoiceNumber')).toBe(true);
    expect(models.get('Sale')?.has('creditedAmount')).toBe(true);
    expect(models.get('Payment')?.has('direction')).toBe(true);
    expect(models.get('StockMovement')?.has('balanceAfter')).toBe(true);
  });

  test('reports nothing missing when both sides are the same', () => {
    const models = modelsAndFieldsFromSchema('prisma/schema.prisma');

    expect(findMissing(models, models)).toEqual([]);
  });

  test('reports a missing model', () => {
    const schema = new Map([['Sale', new Set(['invoiceNumber'])]]);
    const generated = new Map<string, Set<string>>();

    expect(findMissing(schema, generated)).toEqual(['Sale']);
  });

  test('reports a missing field of an existing model', () => {
    const schema = new Map([['Sale', new Set(['invoiceNumber', 'creditedAmount'])]]);
    const generated = new Map([['Sale', new Set(['invoiceNumber'])]]);

    expect(findMissing(schema, generated)).toEqual(['Sale.creditedAmount']);
  });
});
