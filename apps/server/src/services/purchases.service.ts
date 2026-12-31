/**
 * Purchases service - receiving stock from suppliers.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import type { PaymentStatus } from '@wholesale/constants';
import type { Purchase, PurchaseItem } from '@wholesale/types';

export interface PurchaseInput {
  supplierId?: string | null;
  paidAmount: number;
  notes?: string | null;
  items: { productId: string; quantity: number; unitCost: number }[];
}

function toPaymentStatus(total: number, paid: number): PaymentStatus {
  if (paid <= 0) return 'UNPAID';
  if (paid + 0.001 >= total) return 'PAID';
  return 'PARTIAL';
}

async function nextReferenceNumber(prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  const pattern = `${prefix}-${year}-`;
  const last = await prisma.purchase.findFirst({
    where: { referenceNumber: { startsWith: pattern } },
    orderBy: { referenceNumber: 'desc' },
    select: { referenceNumber: true },
  });
  const lastSequence = last
    ? Number.parseInt(last.referenceNumber.slice(pattern.length), 10) || 0
    : 0;
  return `${pattern}${String(lastSequence + 1).padStart(4, '0')}`;
}

export async function listPurchases(options: { page: number; pageSize: number; search?: string }) {
  const where = options.search
    ? { referenceNumber: { contains: options.search, mode: 'insensitive' as const } }
    : {};

  const [total, purchases] = await Promise.all([
    prisma.purchase.count({ where }),
    prisma.purchase.findMany({
      where,
      include: { supplier: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  return {
    items: purchases.map(
      (purchase): Purchase => ({
        id: purchase.id,
        referenceNumber: purchase.referenceNumber,
        supplierId: purchase.supplierId,
        supplierName: purchase.supplier?.name ?? null,
        paymentStatus: purchase.paymentStatus as PaymentStatus,
        subtotal: Number(purchase.subtotal),
        total: Number(purchase.total),
        paidAmount: Number(purchase.paidAmount),
        balance: Number(purchase.balance),
        createdAt: purchase.createdAt.toISOString(),
      }),
    ),
    page: options.page,
    pageSize: options.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function getPurchase(id: string): Promise<Purchase> {
  const purchase = await prisma.purchase.findUnique({
    where: { id },
    include: {
      supplier: { select: { name: true } },
      items: { include: { product: { select: { name: true, sku: true } } } },
    },
  });
  if (!purchase) throw AppError.notFound('Purchase not found');

  const items: PurchaseItem[] = purchase.items.map((item) => ({
    id: item.id,
    productId: item.productId,
    productName: item.product.name,
    sku: item.product.sku,
    quantity: item.quantity,
    unitCost: Number(item.unitCost),
    total: Number(item.total),
  }));

  return {
    id: purchase.id,
    referenceNumber: purchase.referenceNumber,
    supplierId: purchase.supplierId,
    supplierName: purchase.supplier?.name ?? null,
    paymentStatus: purchase.paymentStatus as PaymentStatus,
    subtotal: Number(purchase.subtotal),
    total: Number(purchase.total),
    paidAmount: Number(purchase.paidAmount),
    balance: Number(purchase.balance),
    createdAt: purchase.createdAt.toISOString(),
    items,
  };
}

export async function createPurchase(input: PurchaseInput, userId: string | null): Promise<Purchase> {
  if (input.items.length === 0) {
    throw AppError.badRequest('Add at least one product to the purchase');
  }

  const products = await prisma.product.findMany({
    where: { id: { in: input.items.map((item) => item.productId) } },
  });

  if (products.length !== input.items.length) {
    throw AppError.badRequest('One or more selected products do not exist');
  }

  const shop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });
  const referenceNumber = await nextReferenceNumber(`PO${shop?.invoicePrefix ?? 'INV'}`);

  const purchase = await prisma.$transaction(async (tx) => {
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

    const paidAmount = Math.min(input.paidAmount, subtotal);

    const created = await tx.purchase.create({
      data: {
        referenceNumber,
        supplierId: input.supplierId ?? null,
        userId,
        status: 'COMPLETED',
        paymentStatus: toPaymentStatus(subtotal, paidAmount),
        subtotal,
        total: subtotal,
        paidAmount,
        balance: subtotal - paidAmount,
        notes: input.notes ?? null,
        items: { create: lineItems },
      },
    });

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
          type: 'PURCHASE',
          quantity: item.quantity,
          balanceAfter: updated.stockQuantity,
          reference: referenceNumber,
          notes: 'Purchase received',
        },
      });
    }

    return created;
  });

  const created = await getPurchase(purchase.id);

  // Tell every connected client that purchases and stock have changed.
  broadcast(events.PURCHASE_CREATED, {
    id: created.id,
    referenceNumber: created.referenceNumber,
    total: created.total,
  });
  broadcast(events.STOCK_UPDATED, { reason: 'purchase' });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'purchase' });

  return created;
}
