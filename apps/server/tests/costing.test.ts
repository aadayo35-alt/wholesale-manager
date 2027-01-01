/**
 * Unit tests for the costing helpers.
 *
 * These are pure calculations, so they need no database.
 */
import { describe, expect, test } from 'bun:test';
import {
  averageCostAfterRemoval,
  piecesOf,
  roundCost,
  weightedAverageCost,
} from '../src/services/costing.js';

describe('piecesOf', () => {
  test('a quantity in pieces is taken as it is', () => {
    expect(piecesOf(5, 'PIECE', 24, 'CARTON')).toBe(5);
  });

  test('a quantity in the pack unit is multiplied by the pack size', () => {
    expect(piecesOf(2, 'CARTON', 24, 'CARTON')).toBe(48);
    expect(piecesOf(1, 'DOZEN', 12, 'DOZEN')).toBe(12);
  });

  test('another unit than the pack unit is not converted', () => {
    expect(piecesOf(2, 'PIECE', 24, 'CARTON')).toBe(2);
  });

  test('a product without packs ignores the unit', () => {
    expect(piecesOf(3, 'CARTON', 1, null)).toBe(3);
    expect(piecesOf(3, 'CARTON', 1, 'CARTON')).toBe(3);
  });
});

describe('weightedAverageCost', () => {
  test('the old cost and the new cost are averaged', () => {
    // 10 pieces at 10 and 10 pieces at 20 make an average of 15.
    expect(weightedAverageCost(10, 10, 10, 20)).toBe(15);
  });

  test('an empty stock takes the cost of the incoming goods', () => {
    expect(weightedAverageCost(0, 10, 10, 20)).toBe(20);
  });

  test('the weight of the old stock counts more when it is bigger', () => {
    // 90 pieces at 10 and 10 pieces at 20 make an average of 11.
    expect(weightedAverageCost(90, 10, 10, 20)).toBe(11);
  });
});

describe('averageCostAfterRemoval', () => {
  test('the average of the remaining stock does not change', () => {
    expect(averageCostAfterRemoval(20, 15, 10)).toBe(15);
  });

  test('an empty stock has no average', () => {
    expect(averageCostAfterRemoval(10, 15, 10)).toBe(0);
  });
});

describe('roundCost', () => {
  test('the cost is kept with four decimals', () => {
    expect(roundCost(15.55555)).toBe(15.5556);
  });
});
