/**
 * Purchases service - receiving stock from suppliers.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { balanceOf, paymentStatusOf } from './invoice-balance.js';
import { nextPaymentNumber } from './payment-numbers.js';
import { piecesOf, weightedAverageCost } from './costing.js';
import { syncPartyBalance } from './settlement.js';
import { ensureChartOfAccounts, round2 } from './accounting.service.js';
import { postPayment, postPurchase } from './accounting-posting.service.js';
import type { PaymentStatus } from '@wholesale/constants';
import type { Purchase, PurchaseItem } from '@wholesale/types';

export interface PurchaseInput {
  supplierId?: string | null;
  paidAmount: number;
  notes?: string | null;
  items: {
    productId: string;
    quantity: number;
    /** The unit the quantity was entered in ("PIECE", "CARTON", ...). */
    unitLabel?: string;
    unitCost: number;
  }[];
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
  // The bill is searched by its reference number or by the name of the
  // supplier, because that is what a shop knows about a purchase.
  const where = options.search
    ? {
        OR: [
          { referenceNumber: { contains: options.search, mode: 'insensitive' as const } },
          { supplier: { name: { contains: options.search, mode: 'insensitive' as const } } },
        ],
      }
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
        cancelledAt: purchase.cancelledAt ? purchase.cancelledAt.toISOString() : null,
        cancelReason: purchase.cancelReason,
        subtotal: Number(purchase.subtotal),
        total: Number(purchase.total),
        paidAmount: Number(purchase.paidAmount),
        creditedAmount: Number(purchase.creditedAmount),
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
    pieceQuantity: item.pieceQuantity,
    unitLabel: item.unitLabel,
    unitCost: Number(item.unitCost),
    total: Number(item.total),
  }));

  return {
    id: purchase.id,
    referenceNumber: purchase.referenceNumber,
    supplierId: purchase.supplierId,
    supplierName: purchase.supplier?.name ?? null,
    paymentStatus: purchase.paymentStatus as PaymentStatus,
    cancelledAt: purchase.cancelledAt ? purchase.cancelledAt.toISOString() : null,
    cancelReason: purchase.cancelReason,
    subtotal: Number(purchase.subtotal),
    total: Number(purchase.total),
    paidAmount: Number(purchase.paidAmount),
    creditedAmount: Number(purchase.creditedAmount),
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

  // The stock is kept in pieces, so the quantity is converted before it is
  // compared with the stock and before the cost is worked out.
  const lines = input.items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    if (!product) throw AppError.notFound(`Product ${item.productId} not found`);

    const unitLabel = item.unitLabel ?? 'PIECE';
    const pieceQuantity = piecesOf(item.quantity, unitLabel, product.packSize, product.packUnit);

    return { item, product, unitLabel, pieceQuantity };
  });

  const purchase = await prisma.$transaction(async (tx) => {
    // The book of the shop is written in the same transaction as the purchase,
    // so the bill, the stock and the ledger always agree. If the ledger
    // refuses the entry, the whole purchase is rolled back with it.
    await ensureChartOfAccounts(tx);

    let subtotal = 0;

    const lineItems = lines.map(({ item, unitLabel, pieceQuantity }) => {
      const total = item.quantity * item.unitCost;
      subtotal += total;
      return {
        productId: item.productId,
        quantity: item.quantity,
        pieceQuantity,
        unitLabel,
        unitCost: item.unitCost,
        total,
      };
    });

    const paidAmount = Math.min(input.paidAmount, subtotal);
    const amounts = { total: subtotal, creditedAmount: 0, paidAmount };

    const created = await tx.purchase.create({
      data: {
        referenceNumber,
        supplierId: input.supplierId ?? null,
        userId,
        status: 'COMPLETED',
        paymentStatus: paymentStatusOf(amounts),
        subtotal,
        total: subtotal,
        paidAmount,
        balance: balanceOf(amounts),
        notes: input.notes ?? null,
        items: { create: lineItems },
      },
    });

    // The goods come into the stock and the shop owes the supplier the bill.
    // The book is written in the same transaction as the purchase, so the
    // stock, the bill and the ledger always agree.
    await postPurchase(tx, {
      id: created.id,
      referenceNumber: created.referenceNumber,
      supplierId: created.supplierId,
      total: subtotal,
      cost: round2(subtotal),
      date: created.createdAt,
    });

    // The amount paid at the counter is recorded as a payment, so the supplier
    // ledger and the payments list always tell the same story.
    if (paidAmount > 0) {
      const payment = await tx.payment.create({
        data: {
          number: await nextPaymentNumber(),
          direction: 'PAY',
          amount: paidAmount,
          allocatedAmount: paidAmount,
          method: 'CASH',
          purchaseId: created.id,
          supplierId: created.supplierId,
          userId,
          reference: referenceNumber,
          notes: 'Amount paid with the purchase',
        },
      });

      await tx.paymentAllocation.create({
        data: { paymentId: payment.id, purchaseId: created.id, amount: paidAmount },
      });

      // The money that was paid leaves the cash of the shop and settles what
      // the shop owes the supplier.
      await postPayment(tx, {
        id: payment.id,
        number: payment.number,
        direction: 'PAY',
        amount: paidAmount,
        method: 'CASH',
        customerId: null,
        supplierId: created.supplierId,
        paidAt: payment.paidAt,
        allocated: paidAmount,
        unallocated: 0,
      });
    }

    for (const { item, product, pieceQuantity } of lines) {
      const updated = await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { increment: pieceQuantity } },
        select: { stockQuantity: true },
      });

      // The average cost of the product moves with the purchase: the goods
      // that were already in the stock keep their old cost and the new goods
      // bring the price that was paid for them.
      const lineCost = item.quantity * item.unitCost;
      const costPerPiece = pieceQuantity > 0 ? lineCost / pieceQuantity : 0;
      const avgCost = weightedAverageCost(
        product.stockQuantity,
        Number(product.avgCost),
        pieceQuantity,
        costPerPiece,
      );

      await tx.product.update({
        where: { id: item.productId },
        data: { avgCost },
      });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          userId,
          type: 'PURCHASE',
          quantity: pieceQuantity,
          balanceAfter: updated.stockQuantity,
          reference: referenceNumber,
          notes: 'Purchase received',
        },
      });
    }

    // The balance of the supplier is kept in the supplier row, so it always
    // says the same as the sum of the open bills.
    await syncPartyBalance(tx, 'SUPPLIER', created.supplierId);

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
