/**
 * Stock adjustment service.
 *
 * Adjustments are manual corrections to the stock of a product: damaged
 * stock, expired goods, a physical recount or a correction of a mistake.
 * Every adjustment writes a stock movement so the balance stays explainable.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { adjustmentCostPerPiece, averageCostAfterRemoval, weightedAverageCost } from './costing.js';
import { ensureChartOfAccounts, round2 } from './accounting.service.js';
import { postStockAdjustment } from './accounting-posting.service.js';
import type { StockAdjustmentReason, StockAdjustmentType } from '@wholesale/constants';
import type { StockAdjustment } from '@wholesale/types';

export interface StockAdjustmentInput {
  productId: string;
  type: StockAdjustmentType;
  quantity: number;
  reason: StockAdjustmentReason;
  /** The cost of one piece when stock is added. */
  unitCost?: number | null;
  notes?: string | null;
}

async function nextAdjustmentNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `ADJ-${year}-`;
  const last = await prisma.stockAdjustment.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: 'desc' },
    select: { number: true },
  });

  const lastSequence = last ? Number.parseInt(last.number.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSequence + 1).padStart(4, '0')}`;
}

function mapAdjustment(adjustment: {
  id: string;
  number: string;
  productId: string;
  type: string;
  quantity: number;
  balanceAfter: number;
  reason: string;
  unitCost: unknown;
  notes: string | null;
  createdAt: Date;
  product: { name: string; sku: string };
}): StockAdjustment {
  return {
    id: adjustment.id,
    number: adjustment.number,
    productId: adjustment.productId,
    productName: adjustment.product.name,
    sku: adjustment.product.sku,
    type: adjustment.type as StockAdjustmentType,
    quantity: adjustment.quantity,
    balanceAfter: adjustment.balanceAfter,
    reason: adjustment.reason as StockAdjustmentReason,
    unitCost: Number(adjustment.unitCost),
    notes: adjustment.notes,
    createdAt: adjustment.createdAt.toISOString(),
  };
}

export async function listStockAdjustments(options: {
  page: number;
  pageSize: number;
  productId?: string;
}): Promise<{
  items: StockAdjustment[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const where = options.productId ? { productId: options.productId } : {};

  const [total, adjustments] = await Promise.all([
    prisma.stockAdjustment.count({ where }),
    prisma.stockAdjustment.findMany({
      where,
      include: { product: { select: { name: true, sku: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  return {
    items: adjustments.map(mapAdjustment),
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function createStockAdjustment(
  input: StockAdjustmentInput,
  userId: string | null,
): Promise<StockAdjustment> {
  const product = await prisma.product.findUnique({ where: { id: input.productId } });
  if (!product) throw AppError.notFound('Product not found');

  const currentStock = product.stockQuantity;
  const number = await nextAdjustmentNumber();

  const adjustment = await prisma.$transaction(async (tx) => {
    // The book of the shop is written in the same transaction as the
    // correction of the stock, so the stock and the ledger always agree.
    await ensureChartOfAccounts(tx);

    // Work out the delta and the resulting balance for each adjustment type.
    let delta: number;
    let balanceAfter: number;

    if (input.type === 'ADD') {
      delta = input.quantity;
      balanceAfter = currentStock + delta;
    } else if (input.type === 'SUBTRACT') {
      delta = -input.quantity;
      balanceAfter = currentStock + delta;
      if (balanceAfter < 0) {
        throw AppError.conflict(
          `Cannot remove ${input.quantity} units: only ${currentStock} in stock for ${product.name}`,
        );
      }
    } else {
      // SET = recount. The stored quantity is the difference to the counted one.
      balanceAfter = input.quantity;
      delta = balanceAfter - currentStock;
    }

    const updated = await tx.product.update({
      where: { id: product.id },
      data: { stockQuantity: balanceAfter },
      select: { stockQuantity: true },
    });

    // The average cost follows the stock. What one piece is worth is worked
    // out by the same rule the backfill uses, so the two books always say
    // the same thing: goods that are added are worth what they cost (the
    // given cost, or what they would cost to buy now), goods that go out and
    // a recount are worth what the stock was worth. A recount only says how
    // many pieces are there, not what they cost, so the average cost is kept
    // as it is.
    const costPerPiece = adjustmentCostPerPiece({
      type: input.type,
      unitCost: input.unitCost === null || input.unitCost === undefined ? null : Number(input.unitCost),
      avgCost: Number(product.avgCost),
      purchasePrice: Number(product.purchasePrice),
    });

    let avgCost = Number(product.avgCost);
    if (input.type === 'ADD' && delta > 0) {
      avgCost = weightedAverageCost(
        currentStock,
        Number(product.avgCost),
        delta,
        costPerPiece,
      );
    } else if (input.type === 'SUBTRACT' && delta < 0) {
      avgCost = averageCostAfterRemoval(currentStock, Number(product.avgCost), -delta);
    }
    // A recount that empties the stock leaves no cost behind.
    if (balanceAfter <= 0) avgCost = 0;
    await tx.product.update({ where: { id: product.id }, data: { avgCost } });

    await tx.stockMovement.create({
      data: {
        productId: product.id,
        userId,
        type: 'ADJUSTMENT',
        quantity: delta,
        balanceAfter: updated.stockQuantity,
        reference: number,
        notes: input.notes ?? `${input.type} - ${input.reason}`,
      },
    });

    const adjustmentRow = await tx.stockAdjustment.create({
      data: {
        number,
        productId: product.id,
        userId,
        type: input.type,
        quantity: input.quantity,
        balanceAfter: updated.stockQuantity,
        reason: input.reason,
        unitCost: input.unitCost && input.unitCost > 0 ? input.unitCost : 0,
        notes: input.notes ?? null,
      },
    });

    // The correction of the stock is written in the book as well: goods that
    // were written off are a loss of the shop, goods that were added are
    // worth what they cost.
    await postStockAdjustment(tx, {
      id: adjustmentRow.id,
      number: adjustmentRow.number,
      delta,
      amount: round2(Math.abs(delta) * costPerPiece),
      date: adjustmentRow.createdAt,
    });

    return adjustmentRow;
  });

  const created = await prisma.stockAdjustment.findUnique({
    where: { id: adjustment.id },
    include: { product: { select: { name: true, sku: true } } },
  });

  broadcast(events.ADJUSTMENT_CREATED, {
    id: created?.id,
    number: created?.number,
    productId: product.id,
  });
  broadcast(events.STOCK_UPDATED, { productId: product.id });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'adjustment' });

  return mapAdjustment(created!);
}
