/**
 * Cancelling a sale or a purchase.
 *
 * An invoice is never deleted: the money trail of the shop has to stay
 * complete. Instead the invoice is marked as cancelled, the stock it moved is
 * put back and the payments it received are marked as reversed. Every total
 * and report leaves cancelled invoices out.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import {
  averageCostAfterAddingValue,
  averageCostAfterRemovingValue,
} from './costing.js';
import { syncInvoice } from './settlement.js';
import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * Reverses the payments that settle the invoice that is being cancelled.
 *
 * A payment that settles this invoice and nothing else is reversed, so the
 * money is given back. A payment that also settles another invoice is kept
 * as it is: the part that pointed at this invoice simply stops counting,
 * because the invoice is cancelled.
 */
async function reversePaymentsOfInvoice(
  tx: Tx,
  kind: 'SALE' | 'PURCHASE',
  invoiceId: string,
  fallbackReason: string,
  reason: string | null,
): Promise<void> {
  const where = kind === 'SALE' ? { saleId: invoiceId } : { purchaseId: invoiceId };

  const payments = await tx.payment.findMany({
    where: {
      reversedAt: null,
      OR: [
        { allocations: { some: where } },
        { ...(kind === 'SALE' ? { saleId: invoiceId } : { purchaseId: invoiceId }), allocations: { none: {} } },
      ],
    },
    select: { id: true, allocations: { select: { saleId: true, purchaseId: true } } },
  });

  for (const payment of payments) {
    const touchesOnlyThisInvoice = payment.allocations.every((allocation) =>
      kind === 'SALE'
        ? allocation.saleId === invoiceId
        : allocation.purchaseId === invoiceId,
    );

    if (!touchesOnlyThisInvoice) continue;

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        reversedAt: new Date(),
        reversalReason: reason ?? fallbackReason,
      },
    });
  }
}

/**
 * Cancels a sale.
 *
 * The stock goes back into the inventory, the payments of the invoice are
 * marked as reversed and the invoice itself keeps its number so it can still
 * be found in the book.
 */
export async function cancelSale(
  saleId: string,
  reason: string | null,
  userId: string | null,
): Promise<void> {
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { items: true, payments: true, returns: { select: { id: true } } },
  });
  if (!sale) throw AppError.notFound('Sale not found');
  if (sale.status === 'CANCELLED') {
    throw AppError.conflict(`Invoice ${sale.invoiceNumber} is already cancelled`);
  }
  if (sale.returns.length > 0) {
    throw AppError.conflict(
      `Invoice ${sale.invoiceNumber} already has a return. Cancel the return first.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    // The stock goes back.
    for (const item of sale.items) {
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      const updated = await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { increment: item.pieceQuantity } },
        select: { stockQuantity: true },
      });

      // The goods come back with the value they were sold for, so the average
      // cost of the stock is worked out again.
      const avgCost = averageCostAfterAddingValue(
        product?.stockQuantity ?? 0,
        Number(product?.avgCost ?? 0),
        item.pieceQuantity,
        item.pieceQuantity * Number(item.unitCost),
      );
      await tx.product.update({ where: { id: item.productId }, data: { avgCost } });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          userId,
          type: 'SALE_CANCEL',
          quantity: item.pieceQuantity,
          balanceAfter: updated.stockQuantity,
          reference: sale.invoiceNumber,
          notes: reason ? `Invoice cancelled: ${reason}` : 'Invoice cancelled',
        },
      });
    }

    // The payments that belong to this invoice alone are reversed, not
    // deleted, so the money trail stays whole. A payment that also settles
    // another invoice is kept; the part that pointed at this invoice simply
    // stops counting.
    await reversePaymentsOfInvoice(tx, 'SALE', sale.id, `Invoice ${sale.invoiceNumber} cancelled`, reason);

    await tx.sale.update({
      where: { id: sale.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledById: userId,
        cancelReason: reason ?? null,
        paidAmount: 0,
        balance: 0,
      },
    });

    // The invoice and the balance of the customer are rewritten from the
    // allocations, in the same transaction.
    await syncInvoice(tx, 'SALE', sale.id);
  });

  broadcast(events.SALE_CREATED, { id: sale.id, invoiceNumber: sale.invoiceNumber, cancelled: true });
  broadcast(events.STOCK_UPDATED, { reason: 'sale-cancelled' });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'sale-cancelled' });
}

/**
 * Cancels a purchase.
 *
 * The stock it added is taken out again and the payments that were made are
 * marked as reversed.
 */
export async function cancelPurchase(
  purchaseId: string,
  reason: string | null,
  userId: string | null,
): Promise<void> {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: { items: true, payments: true, returns: { select: { id: true } } },
  });
  if (!purchase) throw AppError.notFound('Purchase not found');
  if (purchase.status === 'CANCELLED') {
    throw AppError.conflict(`Purchase ${purchase.referenceNumber} is already cancelled`);
  }
  if (purchase.returns.length > 0) {
    throw AppError.conflict(
      `Purchase ${purchase.referenceNumber} already has a return. Cancel the return first.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    // The stock goes out again.
    for (const item of purchase.items) {
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      if (!product) throw AppError.notFound('Product not found');
      if (product.stockQuantity < item.pieceQuantity) {
        throw AppError.conflict(
          `Cannot cancel: only ${product.stockQuantity} pieces of ${product.name} are in the stock`,
        );
      }

      const updated = await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { decrement: item.pieceQuantity } },
        select: { stockQuantity: true },
      });

      // The goods leave the stock with the value they were bought for, so the
      // average cost of what stays is worked out again.
      const lineCost = item.quantity * Number(item.unitCost);
      const avgCost = averageCostAfterRemovingValue(
        product.stockQuantity,
        Number(product.avgCost),
        item.pieceQuantity,
        lineCost,
      );
      await tx.product.update({ where: { id: item.productId }, data: { avgCost } });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          userId,
          type: 'PURCHASE_CANCEL',
          quantity: -item.pieceQuantity,
          balanceAfter: updated.stockQuantity,
          reference: purchase.referenceNumber,
          notes: reason ? `Purchase cancelled: ${reason}` : 'Purchase cancelled',
        },
      });
    }

    await reversePaymentsOfInvoice(
      tx,
      'PURCHASE',
      purchase.id,
      `Purchase ${purchase.referenceNumber} cancelled`,
      reason,
    );

    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledById: userId,
        cancelReason: reason ?? null,
        paidAmount: 0,
        balance: 0,
      },
    });

    // The bill and the balance of the supplier are rewritten from the
    // allocations, in the same transaction.
    await syncInvoice(tx, 'PURCHASE', purchase.id);
  });

  broadcast(events.PURCHASE_CREATED, {
    id: purchase.id,
    referenceNumber: purchase.referenceNumber,
    cancelled: true,
  });
  broadcast(events.STOCK_UPDATED, { reason: 'purchase-cancelled' });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'purchase-cancelled' });
}
