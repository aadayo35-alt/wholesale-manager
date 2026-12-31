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
import type { PurchaseReturn, PurchaseReturnItem, SaleReturn, SaleReturnItem } from '@wholesale/types';

export interface SaleReturnInput {
  saleId: string;
  customerId?: string | null;
  notes?: string | null;
  items: { productId: string; quantity: number; unitPrice: number }[];
}

export interface PurchaseReturnInput {
  purchaseId: string;
  supplierId?: string | null;
  notes?: string | null;
  items: { productId: string; quantity: number; unitCost: number }[];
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
  grouped: { productId: string; _sum?: { quantity?: number | null } }[],
  productId: string,
): number {
  const entry = grouped.find((candidate) => candidate.productId === productId);
  return entry ? Number(entry._sum?.quantity ?? 0) : 0;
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
    _sum: { quantity: true },
  });

  assertReturnableQuantities(
    input.items,
    sale.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity - returnedQuantityOf(alreadyReturned, item.productId),
    })),
  );

  const number = await nextReturnNumber('RET');

  const created = await prisma.$transaction(async (tx) => {
    let subtotal = 0;
    let taxAmount = 0;

    const lineItems = input.items.map((item) => {
      const product = products.find((candidate) => candidate.id === item.productId)!;
      const net = item.quantity * item.unitPrice;
      const tax = (net * Number(product.taxRate)) / 100;
      subtotal += net;
      taxAmount += tax;
      return {
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: Number(product.taxRate),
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

    // Returned goods go back into the inventory.
    for (const item of input.items) {
      const updated = await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { increment: item.quantity } },
        select: { stockQuantity: true },
      });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          userId,
          type: 'SALE_RETURN',
          quantity: item.quantity,
          balanceAfter: updated.stockQuantity,
          reference: number,
          notes: 'Sale return',
        },
      });
    }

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
    if (product.stockQuantity < item.quantity) {
      throw AppError.conflict(
        `Cannot return ${item.quantity} units of ${product.name} (only ${product.stockQuantity} in stock)`,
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
    _sum: { quantity: true },
  });

  assertReturnableQuantities(
    input.items,
    purchase.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity - returnedQuantityOf(alreadyReturned, item.productId),
    })),
  );

  const number = await nextPurchaseReturnNumber();

  const created = await prisma.$transaction(async (tx) => {
    let subtotal = 0;

    const lineItems = input.items.map((item) => {
      const total = item.quantity * item.unitCost;
      subtotal += total;
      return {
        productId: item.productId,
        quantity: item.quantity,
        unitCost: item.unitCost,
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

    for (const item of input.items) {
      const updated = await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { decrement: item.quantity } },
        select: { stockQuantity: true },
      });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          userId,
          type: 'PURCHASE_RETURN',
          quantity: -item.quantity,
          balanceAfter: updated.stockQuantity,
          reference: number,
          notes: 'Purchase return',
        },
      });
    }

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
