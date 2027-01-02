/**
 * Returns service.
 *
 * A sale return puts goods back into the inventory and credits the customer.
 * A purchase return removes goods from the inventory and credits the supplier.
 * Both are transactional and always write stock movements.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { balanceOf, paymentStatusOf } from './invoice-balance.js';
import {
  averageCostAfterAddingValue,
  averageCostAfterRemovingValue,
  piecesOf,
} from './costing.js';
import { syncPartyBalance } from './settlement.js';
import { ensureChartOfAccounts, round2 } from './accounting.service.js';
import { postPurchaseReturn, postSaleReturn } from './accounting-posting.service.js';
import type { PurchaseReturn, PurchaseReturnItem, SaleReturn, SaleReturnItem } from '@wholesale/types';

export interface SaleReturnInput {
  saleId: string;
  customerId?: string | null;
  notes?: string | null;
  items: { productId: string; quantity: number; unitLabel?: string; unitPrice: number }[];
}

export interface PurchaseReturnInput {
  purchaseId: string;
  supplierId?: string | null;
  notes?: string | null;
  items: { productId: string; quantity: number; unitLabel?: string; unitCost: number }[];
}

async function nextReturnNumber(prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  const pattern = `${prefix}-${year}-`;
  const last = await prisma.saleReturn.findFirst({
    where: { number: { startsWith: pattern } },
    orderBy: { number: 'desc' },
    select: { number: true },
  });

  const lastSequence = last ? Number.parseInt(last.number.slice(pattern.length), 10) || 0 : 0;
  return `${pattern}${String(lastSequence + 1).padStart(4, '0')}`;
}

async function nextPurchaseReturnNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const pattern = `PRET-${year}-`;
  const last = await prisma.purchaseReturn.findFirst({
    where: { number: { startsWith: pattern } },
    orderBy: { number: 'desc' },
    select: { number: true },
  });

  const lastSequence = last ? Number.parseInt(last.number.slice(pattern.length), 10) || 0 : 0;
  return `${pattern}${String(lastSequence + 1).padStart(4, '0')}`;
}

/** The quantity of a product that was already returned against an invoice. */
function returnedQuantityOf(
  grouped: { productId: string; _sum?: { pieceQuantity?: number | null } }[],
  productId: string,
): number {
  const entry = grouped.find((candidate) => candidate.productId === productId);
  return entry ? Number(entry._sum?.pieceQuantity ?? 0) : 0;
}

/** The pieces of an invoice line that were not returned yet. */
function remainingReturnablePieces(
  item: { productId: string; pieceQuantity: number },
  alreadyReturned: { productId: string; _sum?: { pieceQuantity?: number | null } }[],
): number {
  return Math.max(0, item.pieceQuantity - returnedQuantityOf(alreadyReturned, item.productId));
}

/**
 * The price of one piece of an invoice line, without the tax.
 *
 * The invoice line may have been written in cartons, so the price of the
 * whole line is spread over its pieces.
 */
function netPerPieceOf(item: {
  quantity: number;
  pieceQuantity: number;
  unitPrice?: unknown;
  unitCost?: unknown;
  discount?: unknown;
}): number {
  if (item.pieceQuantity <= 0) return 0;
  const price = item.unitPrice ?? item.unitCost ?? 0;
  const net = Number(price) * item.quantity - Number(item.discount ?? 0);
  return net / item.pieceQuantity;
}

/**
 * Makes sure the returned quantity is not larger than the quantity that was
 * invoiced (or received) for the same product.
 */
function assertReturnableQuantities(
  items: { productId: string; quantity: number }[],
  invoicedItems: { productId: string; quantity: number }[],
): void {
  for (const item of items) {
    const invoiced = invoicedItems
      .filter((candidate) => candidate.productId === item.productId)
      .reduce((sum, candidate) => sum + candidate.quantity, 0);

    if (item.quantity > invoiced) {
      throw AppError.conflict(
        `Cannot return ${item.quantity} units: only ${invoiced} were invoiced for this product`,
      );
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Sale returns                                                               */
/* -------------------------------------------------------------------------- */

export async function listSaleReturns(options: { page: number; pageSize: number }) {
  const [total, returns] = await Promise.all([
    prisma.saleReturn.count(),
    prisma.saleReturn.findMany({
      include: {
        customer: { select: { name: true } },
        sale: { select: { invoiceNumber: true } },
        items: { include: { product: { select: { name: true, sku: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  const items: SaleReturn[] = returns.map((entry) => ({
    id: entry.id,
    number: entry.number,
    saleId: entry.saleId,
    invoiceNumber: entry.sale?.invoiceNumber ?? null,
    customerId: entry.customerId,
    customerName: entry.customer?.name ?? null,
    subtotal: Number(entry.subtotal),
    taxAmount: Number(entry.taxAmount),
    total: Number(entry.total),
    notes: entry.notes,
    createdAt: entry.createdAt.toISOString(),
    items: entry.items.map(
      (item): SaleReturnItem => ({
        id: item.id,
        productId: item.productId,
        productName: item.product.name,
        sku: item.product.sku,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        taxRate: Number(item.taxRate),
        total: Number(item.total),
      }),
    ),
  }));

  return {
    items,
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function createSaleReturn(
  input: SaleReturnInput,
  userId: string | null,
): Promise<SaleReturn> {
  if (input.items.length === 0) throw AppError.badRequest('Add at least one product to the return');

  const products = await prisma.product.findMany({
    where: { id: { in: input.items.map((item) => item.productId) } },
  });
  if (products.length !== input.items.length) {
    throw AppError.badRequest('One or more selected products do not exist');
  }

  // The invoice is loaded up front so the returned quantity can be checked
  // against the quantity that was actually invoiced.
  const sale = await prisma.sale.findUnique({
    where: { id: input.saleId },
    include: { items: true },
  });
  if (!sale) throw AppError.notFound('Sale not found');

  // Goods that were already returned against this invoice do not count
  // towards the quantity that may still be returned.
  const alreadyReturned = await prisma.saleReturnItem.groupBy({
    by: ['productId'],
    where: { return: { saleId: input.saleId } },
    _sum: { pieceQuantity: true },
  });

  // The returned quantity is counted in pieces, because that is what goes
  // back into the stock.
  const lines = input.items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.productId)!;
    const saleItem = sale.items.find((candidate) => candidate.productId === item.productId);

    const pieceQuantity = piecesOf(
      item.quantity,
      item.unitLabel ?? 'PIECE',
      product.packSize,
      product.packUnit,
    );

    // The value of the returned goods comes from the invoice line, so the
    // customer is credited with exactly what they were charged.
    const pricePerPiece = saleItem ? netPerPieceOf(saleItem) : item.unitPrice;
    const taxRate = saleItem ? Number(saleItem.taxRate) : Number(product.taxRate);

    // The cost basis is separate from the price: the goods go back into the
    // stock with the cost they had, not with the price they were sold for.
    const costPerPiece = saleItem
      ? Number(saleItem.unitCost)
      : Number(product.avgCost);

    return { item, product, saleItem, pieceQuantity, pricePerPiece, costPerPiece, taxRate };
  });

  assertReturnableQuantities(
    lines.map((line) => ({ productId: line.item.productId, quantity: line.pieceQuantity })),
    sale.items.map((item) => ({
      productId: item.productId,
      quantity: remainingReturnablePieces(item, alreadyReturned),
    })),
  );

  const number = await nextReturnNumber('RET');

  const created = await prisma.$transaction(async (tx) => {
    // The book of the shop is written in the same transaction as the return,
    // so the stock, the invoice and the ledger always agree.
    await ensureChartOfAccounts(tx);

    let subtotal = 0;
    let taxAmount = 0;

    const lineItems = lines.map(({ item, pieceQuantity, pricePerPiece, taxRate }) => {
      const net = pieceQuantity * pricePerPiece;
      const tax = (net * taxRate) / 100;
      subtotal += net;
      taxAmount += tax;
      return {
        productId: item.productId,
        quantity: pieceQuantity,
        pieceQuantity,
        unitPrice: pricePerPiece,
        taxRate,
        total: net + tax,
      };
    });

    const total = subtotal + taxAmount;

    let customerId = input.customerId ?? null;

    {
      const sale = await tx.sale.findUnique({ where: { id: input.saleId } });
      if (!sale) throw AppError.notFound('Sale not found');
      customerId = sale.customerId ?? customerId;

      // Credit the original invoice: the returned goods reduce what the
      // customer still owes. The money that was already paid is untouched,
      // only the value of the returned goods is credited back.
      const creditedAmount = Number(sale.creditedAmount) + total;
      const paidAmount = Number(sale.paidAmount);
      const amounts = {
        total: Number(sale.total),
        creditedAmount,
        paidAmount,
      };

      await tx.sale.update({
        where: { id: sale.id },
        data: {
          creditedAmount,
          balance: balanceOf(amounts),
          paymentStatus: paymentStatusOf(amounts),
        },
      });
    }

    const entry = await tx.saleReturn.create({
      data: {
        number,
        saleId: input.saleId,
        customerId,
        userId,
        status: 'COMPLETED',
        subtotal,
        taxAmount,
        total,
        notes: input.notes ?? null,
        items: { create: lineItems },
      },
    });

    // The goods come back into the stock, so the inventory is worth what they
    // cost again. The customer is credited with what they were charged.
    await postSaleReturn(tx, {
      id: entry.id,
      number: entry.number,
      customerId: entry.customerId,
      total,
      taxAmount,
      cost: round2(
        lines.reduce((sum, line) => sum + line.pieceQuantity * line.costPerPiece, 0),
      ),
      date: entry.createdAt,
    });

    // Returned goods go back into the inventory.
    for (const line of lines) {
      const product = await tx.product.findUnique({ where: { id: line.item.productId } });
      const updated = await tx.product.update({
        where: { id: line.item.productId },
        data: { stockQuantity: { increment: line.pieceQuantity } },
        select: { stockQuantity: true },
      });

      // The goods come back with the cost they were sold for, so the average
      // cost of the stock is worked out again.
      const avgCost = averageCostAfterAddingValue(
        product?.stockQuantity ?? 0,
        Number(product?.avgCost ?? 0),
        line.pieceQuantity,
        line.pieceQuantity * line.costPerPiece,
      );
      await tx.product.update({ where: { id: line.item.productId }, data: { avgCost } });

      await tx.stockMovement.create({
        data: {
          productId: line.item.productId,
          userId,
          type: 'SALE_RETURN',
          quantity: line.pieceQuantity,
          balanceAfter: updated.stockQuantity,
          reference: number,
          notes: 'Sale return',
        },
      });
    }

    // The balance of the customer is kept in the customer row, so it always
    // says the same as the sum of the open invoices.
    await syncPartyBalance(tx, 'CUSTOMER', customerId);

    return entry;
  });

  const result = await prisma.saleReturn.findUnique({
    where: { id: created.id },
    include: {
      customer: { select: { name: true } },
      sale: { select: { invoiceNumber: true } },
      items: { include: { product: { select: { name: true, sku: true } } } },
    },
  });

  broadcast(events.RETURN_CREATED, { id: created.id, number, type: 'SALE_RETURN' });
  broadcast(events.STOCK_UPDATED, {});
  broadcast(events.DASHBOARD_UPDATED, { reason: 'sale_return' });

  return {
    id: result!.id,
    number: result!.number,
    saleId: result!.saleId,
    invoiceNumber: result!.sale?.invoiceNumber ?? null,
    customerId: result!.customerId,
    customerName: result!.customer?.name ?? null,
    subtotal: Number(result!.subtotal),
    taxAmount: Number(result!.taxAmount),
    total: Number(result!.total),
    notes: result!.notes,
    createdAt: result!.createdAt.toISOString(),
    items: result!.items.map(
      (item): SaleReturnItem => ({
        id: item.id,
        productId: item.productId,
        productName: item.product.name,
        sku: item.product.sku,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        taxRate: Number(item.taxRate),
        total: Number(item.total),
      }),
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* Purchase returns                                                           */
/* -------------------------------------------------------------------------- */

export async function listPurchaseReturns(options: { page: number; pageSize: number }) {
  const [total, returns] = await Promise.all([
    prisma.purchaseReturn.count(),
    prisma.purchaseReturn.findMany({
      include: {
        supplier: { select: { name: true } },
        purchase: { select: { referenceNumber: true } },
        items: { include: { product: { select: { name: true, sku: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  const items: PurchaseReturn[] = returns.map((entry) => ({
    id: entry.id,
    number: entry.number,
    purchaseId: entry.purchaseId,
    referenceNumber: entry.purchase?.referenceNumber ?? null,
    supplierId: entry.supplierId,
    supplierName: entry.supplier?.name ?? null,
    subtotal: Number(entry.subtotal),
    total: Number(entry.total),
    notes: entry.notes,
    createdAt: entry.createdAt.toISOString(),
    items: entry.items.map(
      (item): PurchaseReturnItem => ({
        id: item.id,
        productId: item.productId,
        productName: item.product.name,
        sku: item.product.sku,
        quantity: item.quantity,
        unitCost: Number(item.unitCost),
        total: Number(item.total),
      }),
    ),
  }));

  return {
    items,
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function createPurchaseReturn(
  input: PurchaseReturnInput,
  userId: string | null,
): Promise<PurchaseReturn> {
  if (input.items.length === 0) throw AppError.badRequest('Add at least one product to the return');

  const products = await prisma.product.findMany({
    where: { id: { in: input.items.map((item) => item.productId) } },
  });
  if (products.length !== input.items.length) {
    throw AppError.badRequest('One or more selected products do not exist');
  }

  // Goods can only be returned if they are actually in stock.
  for (const item of input.items) {
    const product = products.find((candidate) => candidate.id === item.productId)!;
    const pieceQuantity = piecesOf(
      item.quantity,
      item.unitLabel ?? 'PIECE',
      product.packSize,
      product.packUnit,
    );
    if (product.stockQuantity < pieceQuantity) {
      throw AppError.conflict(
        `Cannot return ${pieceQuantity} pieces of ${product.name} (only ${product.stockQuantity} in stock)`,
      );
    }
  }

  // The purchase bill is loaded up front so the returned quantity can be
  // checked against the quantity that was actually received.
  const purchase = await prisma.purchase.findUnique({
    where: { id: input.purchaseId },
    include: { items: true },
  });
  if (!purchase) throw AppError.notFound('Purchase not found');

  const alreadyReturned = await prisma.purchaseReturnItem.groupBy({
    by: ['productId'],
    where: { return: { purchaseId: input.purchaseId } },
    _sum: { pieceQuantity: true },
  });

  // The returned quantity is counted in pieces, because that is what leaves
  // the stock.
  const lines = input.items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.productId)!;
    const purchaseItem = purchase.items.find((candidate) => candidate.productId === item.productId);

    const pieceQuantity = piecesOf(
      item.quantity,
      item.unitLabel ?? 'PIECE',
      product.packSize,
      product.packUnit,
    );

    // The value comes from the bill, so the supplier is credited with
    // exactly what was paid for the goods.
    const costPerPiece = purchaseItem ? netPerPieceOf(purchaseItem) : item.unitCost;

    return { item, product, pieceQuantity, costPerPiece };
  });

  assertReturnableQuantities(
    lines.map((line) => ({ productId: line.item.productId, quantity: line.pieceQuantity })),
    purchase.items.map((item) => ({
      productId: item.productId,
      quantity: remainingReturnablePieces(item, alreadyReturned),
    })),
  );

  const number = await nextPurchaseReturnNumber();

  const created = await prisma.$transaction(async (tx) => {
    await ensureChartOfAccounts(tx);

    let subtotal = 0;

    const lineItems = lines.map(({ item, pieceQuantity, costPerPiece }) => {
      const total = pieceQuantity * costPerPiece;
      subtotal += total;
      return {
        productId: item.productId,
        quantity: pieceQuantity,
        pieceQuantity,
        unitCost: costPerPiece,
        total,
      };
    });

    let supplierId = input.supplierId ?? null;

    {
      const purchase = await tx.purchase.findUnique({ where: { id: input.purchaseId } });
      if (!purchase) throw AppError.notFound('Purchase not found');
      supplierId = purchase.supplierId ?? supplierId;

      // The returned goods reduce what we owe to the supplier.
      const creditedAmount = Number(purchase.creditedAmount) + subtotal;
      const paidAmount = Number(purchase.paidAmount);
      const amounts = {
        total: Number(purchase.total),
        creditedAmount,
        paidAmount,
      };

      await tx.purchase.update({
        where: { id: purchase.id },
        data: {
          creditedAmount,
          balance: balanceOf(amounts),
          paymentStatus: paymentStatusOf(amounts),
        },
      });
    }

    const entry = await tx.purchaseReturn.create({
      data: {
        number,
        purchaseId: input.purchaseId,
        supplierId,
        userId,
        status: 'COMPLETED',
        subtotal,
        total: subtotal,
        notes: input.notes ?? null,
        items: { create: lineItems },
      },
    });

    // The goods leave the stock again, so the inventory is worth less. The
    // supplier is credited with what the goods are worth.
    await postPurchaseReturn(tx, {
      id: entry.id,
      number: entry.number,
      supplierId: entry.supplierId,
      total: subtotal,
      cost: round2(
        lines.reduce((sum, line) => sum + line.pieceQuantity * line.costPerPiece, 0),
      ),
      date: entry.createdAt,
    });

    for (const line of lines) {
      const product = await tx.product.findUnique({ where: { id: line.item.productId } });
      const updated = await tx.product.update({
        where: { id: line.item.productId },
        data: { stockQuantity: { decrement: line.pieceQuantity } },
        select: { stockQuantity: true },
      });

      // The goods leave the stock with the cost they were bought for, so the
      // average cost of what stays is worked out again.
      const avgCost = averageCostAfterRemovingValue(
        product?.stockQuantity ?? 0,
        Number(product?.avgCost ?? 0),
        line.pieceQuantity,
        line.pieceQuantity * line.costPerPiece,
      );
      await tx.product.update({ where: { id: line.item.productId }, data: { avgCost } });

      await tx.stockMovement.create({
        data: {
          productId: line.item.productId,
          userId,
          type: 'PURCHASE_RETURN',
          quantity: -line.pieceQuantity,
          balanceAfter: updated.stockQuantity,
          reference: number,
          notes: 'Purchase return',
        },
      });
    }

    // The balance of the supplier is kept in the supplier row, so it always
    // says the same as the sum of the open bills.
    await syncPartyBalance(tx, 'SUPPLIER', supplierId);

    return entry;
  });

  const result = await prisma.purchaseReturn.findUnique({
    where: { id: created.id },
    include: {
      supplier: { select: { name: true } },
      purchase: { select: { referenceNumber: true } },
      items: { include: { product: { select: { name: true, sku: true } } } },
    },
  });

  broadcast(events.RETURN_CREATED, { id: created.id, number, type: 'PURCHASE_RETURN' });
  broadcast(events.STOCK_UPDATED, {});
  broadcast(events.DASHBOARD_UPDATED, { reason: 'purchase_return' });

  return {
    id: result!.id,
    number: result!.number,
    purchaseId: result!.purchaseId,
    referenceNumber: result!.purchase?.referenceNumber ?? null,
    supplierId: result!.supplierId,
    supplierName: result!.supplier?.name ?? null,
    subtotal: Number(result!.subtotal),
    total: Number(result!.total),
    notes: result!.notes,
    createdAt: result!.createdAt.toISOString(),
    items: result!.items.map(
      (item): PurchaseReturnItem => ({
        id: item.id,
        productId: item.productId,
        productName: item.product.name,
        sku: item.product.sku,
        quantity: item.quantity,
        unitCost: Number(item.unitCost),
        total: Number(item.total),
      }),
    ),
  };
}
