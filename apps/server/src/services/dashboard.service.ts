/**
 * Dashboard aggregation service.
 *
 * All figures are computed from the database - no placeholder numbers are ever
 * presented as real financial records. When the database is empty the API
 * returns zeroed metrics and the UI renders an explicit empty state.
 */
import { prisma } from '../lib/prisma.js';
import { LOW_STOCK_THRESHOLD } from '@wholesale/constants';
import type {
  DashboardStat,
  DashboardSummary,
  LowStockItem,
  RecentTransaction,
} from '@wholesale/types';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const todayStart = startOfToday();
  const tomorrowStart = new Date(todayStart.getTime() + DAY_IN_MS);
  const sevenDaysAgo = new Date(todayStart.getTime() - 6 * DAY_IN_MS);

  const [
    totalProducts,
    todaySales,
    todayPurchases,
    receivableAgg,
    payableAgg,
    products,
    recentSales,
    recentPurchases,
    trendSales,
  ] = await Promise.all([
    prisma.product.count({ where: { isActive: true } }),
    prisma.sale.aggregate({
      where: { status: 'COMPLETED', createdAt: { gte: todayStart, lt: tomorrowStart } },
      _sum: { total: true },
    }),
    prisma.purchase.aggregate({
      where: { status: 'COMPLETED', createdAt: { gte: todayStart, lt: tomorrowStart } },
      _sum: { total: true },
    }),
    prisma.sale.aggregate({
      where: { status: 'COMPLETED' },
      _sum: { balance: true },
    }),
    prisma.purchase.aggregate({
      where: { status: 'COMPLETED' },
      _sum: { balance: true },
    }),
    prisma.product.findMany({
      where: { isActive: true },
      select: {
        id: true,
        sku: true,
        name: true,
        stockQuantity: true,
        reorderLevel: true,
        unit: true,
        purchasePrice: true,
        avgCost: true,
        salePrice: true,
        category: { select: { name: true } },
      },
      orderBy: [{ stockQuantity: 'asc' }, { name: 'asc' }],
    }),
    prisma.sale.findMany({
      where: { status: 'COMPLETED' },
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { name: true } } },
    }),
    prisma.purchase.findMany({
      where: { status: 'COMPLETED' },
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: { supplier: { select: { name: true } } },
    }),
    prisma.sale.findMany({
      where: { status: 'COMPLETED', createdAt: { gte: sevenDaysAgo } },
      select: { createdAt: true, total: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  // The stock is valued twice from the same scan of the catalogue: once at
  // the average cost, which is the money the shop has tied up in the stock,
  // and once at the sale price, which is the value if everything is sold.
  // The catalogue is therefore only read once per dashboard request.
  let stockValueAtCost = 0;
  let stockValueAtSale = 0;
  let unitsInStock = 0;
  for (const product of products) {
    // The stock is valued at the weighted average cost, which is what the
    // goods really cost. The purchase price is only the last known price.
    stockValueAtCost += toNumber(product.avgCost) * product.stockQuantity;
    stockValueAtSale += toNumber(product.salePrice) * product.stockQuantity;
    unitsInStock += product.stockQuantity;
  }

  const lowStockItems: LowStockItem[] = products
    .filter((product) => {
      const threshold = product.reorderLevel > 0 ? product.reorderLevel : LOW_STOCK_THRESHOLD;
      return product.stockQuantity <= threshold;
    })
    .slice(0, 10)
    .map((product) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      stockQuantity: product.stockQuantity,
      reorderLevel: product.reorderLevel,
      unit: product.unit as LowStockItem['unit'],
      categoryName: product.category?.name ?? null,
    }));

  const stats: DashboardStat[] = [
    {
      key: 'totalProducts',
      label: 'Total Products',
      value: totalProducts,
      format: 'number',
      hint: 'Active catalogue items',
    },
    {
      key: 'todaySales',
      label: "Today's Sales",
      value: toNumber(todaySales._sum.total),
      format: 'currency',
      hint: 'Completed sales recorded today',
    },
    {
      key: 'todayPurchases',
      label: "Today's Purchases",
      value: toNumber(todayPurchases._sum.total),
      format: 'currency',
      hint: 'Purchase orders received today',
    },
    {
      key: 'customerReceivables',
      label: 'Customer Receivables',
      value: toNumber(receivableAgg._sum.balance),
      format: 'currency',
      hint: 'Outstanding amount owed by customers',
    },
    {
      key: 'supplierPayables',
      label: 'Supplier Payables',
      value: toNumber(payableAgg._sum.balance),
      format: 'currency',
      hint: 'Outstanding amount owed to suppliers',
    },
    {
      key: 'totalStockValue',
      label: 'Total Stock Value',
      value: stockValueAtCost,
      format: 'currency',
      hint: `At average cost across ${unitsInStock} units in stock`,
    },
    {
      key: 'potentialProfit',
      label: 'Expected Margin',
      value: stockValueAtSale - stockValueAtCost,
      format: 'currency',
      hint: 'What the stock is worth when it is sold, minus what it cost',
    },
  ];

  const recentTransactions: RecentTransaction[] = [
    ...recentSales.map((sale) => ({
      id: sale.id,
      type: 'SALE' as const,
      reference: sale.invoiceNumber,
      partyName: sale.customer?.name ?? null,
      total: toNumber(sale.total),
      status: sale.paymentStatus as RecentTransaction['status'],
      createdAt: sale.createdAt.toISOString(),
    })),
    ...recentPurchases.map((purchase) => ({
      id: purchase.id,
      type: 'PURCHASE' as const,
      reference: purchase.referenceNumber,
      partyName: purchase.supplier?.name ?? null,
      total: toNumber(purchase.total),
      status: purchase.paymentStatus as RecentTransaction['status'],
      createdAt: purchase.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8);

  const salesTrendMap = new Map<string, number>();
  for (const sale of trendSales) {
    const key = sale.createdAt.toISOString().slice(0, 10);
    salesTrendMap.set(key, (salesTrendMap.get(key) ?? 0) + toNumber(sale.total));
  }
  const salesTrend: { date: string; total: number }[] = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(sevenDaysAgo.getTime() + index * DAY_IN_MS).toISOString().slice(0, 10);
    salesTrend.push({ date, total: salesTrendMap.get(date) ?? 0 });
  }

  const hasLiveData =
    totalProducts > 0 ||
    recentTransactions.length > 0 ||
    toNumber(todaySales._sum.total) > 0 ||
    toNumber(todayPurchases._sum.total) > 0;

  return {
    hasLiveData,
    stats,
    recentTransactions,
    lowStockItems,
    salesTrend,
    generatedAt: new Date().toISOString(),
  };
}
