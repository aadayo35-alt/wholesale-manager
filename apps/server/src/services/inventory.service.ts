/**
 * Inventory service - the stock of the shop, one row per product.
 *
 * The value of the stock is shown at the average cost, because that is the
 * money the shop has really tied up in the stock. The value at the sale price
 * is shown next to it, so the shop can see the profit that is waiting.
 */
import { prisma } from '../lib/prisma.js';
import type { InventoryItem, InventorySummary, StockState } from '@wholesale/types';

export interface InventoryOptions {
  page: number;
  pageSize: number;
  search?: string;
  categoryId?: string;
  /** Only show the products whose stock is at or below the reorder level. */
  lowStockOnly?: boolean;
}

function stateOf(stockQuantity: number, reorderLevel: number): StockState {
  if (stockQuantity <= 0) return 'OUT';
  if (stockQuantity <= reorderLevel) return 'LOW';
  return 'OK';
}

export async function listInventory(options: InventoryOptions) {
  const where = {
    ...(options.categoryId ? { categoryId: options.categoryId } : {}),
    // The reorder level of the product itself is compared with its stock, so
    // the filter follows the level the shop set for that product.
    ...(options.lowStockOnly
      ? {
          OR: [
            { stockQuantity: { lte: 0 } },
            { stockQuantity: { lte: prisma.product.fields.reorderLevel } },
          ],
        }
      : {}),
    ...(options.search
      ? {
          AND: [
            {
              OR: [
                { name: { contains: options.search, mode: 'insensitive' as const } },
                { sku: { contains: options.search, mode: 'insensitive' as const } },
              ],
            },
          ],
        }
      : {}),
  };

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      include: { category: { select: { name: true } } },
      orderBy: [{ stockQuantity: 'asc' }, { name: 'asc' }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  const items: InventoryItem[] = products.map((product) => {
    const purchasePrice = Number(product.purchasePrice);
    const salePrice = Number(product.salePrice);
    // The stock is valued at the average cost, because that is what the goods
    // in the stock really cost. The purchase price is only the last price.
    const avgCost = Number(product.avgCost);

    return {
      id: product.id,
      sku: product.sku,
      name: product.name,
      unit: product.unit as InventoryItem['unit'],
      categoryId: product.categoryId,
      categoryName: product.category?.name ?? null,
      stockQuantity: product.stockQuantity,
      reorderLevel: product.reorderLevel,
      purchasePrice,
      avgCost,
      salePrice,
      costValue: product.stockQuantity * avgCost,
      retailValue: product.stockQuantity * salePrice,
      state: stateOf(product.stockQuantity, product.reorderLevel),
      updatedAt: product.updatedAt.toISOString(),
    };
  });

  return {
    items,
    page: options.page,
    pageSize: options.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

/**
 * The totals of the whole stock.
 *
 * The rows are read once with only the three columns that are needed, so the
 * totals are computed from every product and not only from the page that is
 * on the screen. One query, no per-product queries.
 */
export async function inventorySummary(categoryId?: string): Promise<InventorySummary> {
  const rows = await prisma.product.findMany({
    where: categoryId ? { categoryId } : {},
    select: { stockQuantity: true, avgCost: true, salePrice: true, reorderLevel: true },
  });

  let totalQuantity = 0;
  let totalCostValue = 0;
  let totalRetailValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const row of rows) {
    totalQuantity += row.stockQuantity;
    totalCostValue += row.stockQuantity * Number(row.avgCost);
    totalRetailValue += row.stockQuantity * Number(row.salePrice);

    if (row.stockQuantity <= 0) {
      outOfStockCount += 1;
    } else if (row.stockQuantity <= row.reorderLevel) {
      lowStockCount += 1;
    }
  }

  return {
    productCount: rows.length,
    totalQuantity,
    totalCostValue,
    totalRetailValue,
    lowStockCount,
    outOfStockCount,
  };
}
