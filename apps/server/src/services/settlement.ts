/**
 * Settlement helpers.
 *
 * These helpers keep the money in one place:
 *
 *  - an allocation is the link between a payment and an invoice. It is only
 *    *effective* while the payment has not been reversed and the invoice it
 *    settles has not been cancelled.
 *  - the paid amount of an invoice is the sum of its effective allocations.
 *  - the closing balance of a party is its opening balance plus the balances
 *    of the invoices that are still open.
 *
 * Everything runs inside the transaction of the operation that caused the
 * change, so a half-finished payment can never be seen.
 */
import type { Prisma } from '@prisma/client';
import { balanceOf, paymentStatusOf } from './invoice-balance.js';

export type Tx = Prisma.TransactionClient;

/** An invoice that a part of a payment settles. */
export type InvoiceKind = 'SALE' | 'PURCHASE';

/** One link between a payment and the invoice it settles. */
interface Link {
  paymentId: string;
  amount: number;
  reversed: boolean;
}

/**
 * The links between a payment and an invoice.
 *
 * New payments write their links as allocations. Payments that were recorded
 * before the allocations existed only carry the invoice on the payment itself,
 * so they are read from there as well. That way the money of an older
 * payment is still counted.
 */
async function linksOfInvoice(tx: Tx, kind: InvoiceKind, invoiceId: string): Promise<Link[]> {
  const where = kind === 'SALE' ? { saleId: invoiceId } : { purchaseId: invoiceId };

  const allocations = await tx.paymentAllocation.findMany({
    where,
    select: {
      paymentId: true,
      amount: true,
      payment: { select: { reversedAt: true } },
    },
  });

  const links: Link[] = allocations.map((allocation) => ({
    paymentId: allocation.paymentId,
    amount: Number(allocation.amount),
    reversed: allocation.payment.reversedAt !== null,
  }));

  // The payments that were recorded before allocations existed.
  const legacy = await tx.payment.findMany({
    where: {
      ...(kind === 'SALE' ? { saleId: invoiceId } : { purchaseId: invoiceId }),
      reversedAt: null,
      allocations: { none: {} },
    },
    select: { id: true, amount: true },
  });

  for (const payment of legacy) {
    links.push({ paymentId: payment.id, amount: Number(payment.amount), reversed: false });
  }

  return links;
}

/** The links of one payment with all the invoices it settles. */
async function linksOfPayment(tx: Tx, paymentId: string): Promise<Link[]> {
  const allocations = await tx.paymentAllocation.findMany({
    where: { paymentId },
    select: {
      amount: true,
      payment: { select: { reversedAt: true } },
      sale: { select: { status: true } },
      purchase: { select: { status: true } },
    },
  });

  const links: Link[] = allocations.map((allocation) => ({
    paymentId,
    amount: Number(allocation.amount),
    reversed:
      allocation.payment.reversedAt !== null ||
      (allocation.sale ? allocation.sale.status !== 'COMPLETED' : false) ||
      (allocation.purchase ? allocation.purchase.status !== 'COMPLETED' : false),
  }));

  // A payment that was recorded before allocations existed settles the single
  // invoice it points at, unless that invoice was cancelled.
  const payment = await tx.payment.findUnique({
    where: { id: paymentId },
    select: {
      amount: true,
      reversedAt: true,
      sale: { select: { id: true, status: true } },
      purchase: { select: { id: true, status: true } },
    },
  });

  if (payment && allocations.length === 0) {
    if (payment.sale && payment.sale.status === 'COMPLETED') {
      links.push({
        paymentId,
        amount: Number(payment.amount),
        reversed: payment.reversedAt !== null,
      });
    }
    if (payment.purchase && payment.purchase.status === 'COMPLETED') {
      links.push({
        paymentId,
        amount: Number(payment.amount),
        reversed: payment.reversedAt !== null,
      });
    }
  }

  return links;
}

/**
 * The part of a payment that is applied to an invoice.
 *
 * A reversed payment settles nothing, and an allocation to a cancelled
 * invoice is void as well.
 */
export async function effectivePaidAmount(
  tx: Tx,
  kind: InvoiceKind,
  invoiceId: string,
): Promise<number> {
  const links = await linksOfInvoice(tx, kind, invoiceId);
  return links
    .filter((link) => !link.reversed)
    .reduce((sum, link) => sum + link.amount, 0);
}

/** The part of a payment that is applied to invoices that are still open. */
export async function effectiveAllocatedAmount(tx: Tx, paymentId: string): Promise<number> {
  const links = await linksOfPayment(tx, paymentId);
  return links
    .filter((link) => !link.reversed)
    .reduce((sum, link) => sum + link.amount, 0);
}

/**
 * Rewrites the paid amount and the balance of an invoice from its
 * allocations, and then the closing balance of the party it belongs to.
 */
export async function syncInvoice(
  tx: Tx,
  kind: InvoiceKind,
  invoiceId: string,
): Promise<void> {
  if (kind === 'SALE') {
    const sale = await tx.sale.findUnique({ where: { id: invoiceId } });
    if (!sale) return;

    const cancelled = sale.status === 'CANCELLED';
    const paidAmount = cancelled ? 0 : await effectivePaidAmount(tx, 'SALE', invoiceId);
    const amounts = {
      total: Number(sale.total),
      creditedAmount: Number(sale.creditedAmount),
      paidAmount,
    };

    await tx.sale.update({
      where: { id: sale.id },
      data: {
        paidAmount,
        balance: cancelled ? 0 : balanceOf(amounts),
        ...(cancelled ? {} : { paymentStatus: paymentStatusOf(amounts) }),
      },
    });

    await syncPaymentsOfInvoice(tx, 'SALE', invoiceId);
    await syncPartyBalance(tx, 'CUSTOMER', sale.customerId);
    return;
  }

  const purchase = await tx.purchase.findUnique({ where: { id: invoiceId } });
  if (!purchase) return;

  const cancelled = purchase.status === 'CANCELLED';
  const paidAmount = cancelled ? 0 : await effectivePaidAmount(tx, 'PURCHASE', invoiceId);
  const amounts = {
    total: Number(purchase.total),
    creditedAmount: Number(purchase.creditedAmount),
    paidAmount,
  };

  await tx.purchase.update({
    where: { id: purchase.id },
    data: {
      paidAmount,
      balance: cancelled ? 0 : balanceOf(amounts),
      ...(cancelled ? {} : { paymentStatus: paymentStatusOf(amounts) }),
    },
  });

  await syncPaymentsOfInvoice(tx, 'PURCHASE', invoiceId);
  await syncPartyBalance(tx, 'SUPPLIER', purchase.supplierId);
}

/** Rewrites how much of every payment that touches the invoice is applied. */
async function syncPaymentsOfInvoice(
  tx: Tx,
  kind: InvoiceKind,
  invoiceId: string,
): Promise<void> {
  const where = kind === 'SALE' ? { saleId: invoiceId } : { purchaseId: invoiceId };
  const allocations = await tx.paymentAllocation.findMany({
    where,
    select: { paymentId: true },
  });

  const paymentIds = new Set(allocations.map((allocation) => allocation.paymentId));

  // The payments that were recorded before allocations existed.
  const legacy = await tx.payment.findMany({
    where: {
      ...(kind === 'SALE' ? { saleId: invoiceId } : { purchaseId: invoiceId }),
      allocations: { none: {} },
    },
    select: { id: true },
  });
  for (const payment of legacy) paymentIds.add(payment.id);

  for (const paymentId of paymentIds) {
    const allocatedAmount = await effectiveAllocatedAmount(tx, paymentId);
    await tx.payment.update({ where: { id: paymentId }, data: { allocatedAmount } });
  }
}

/** Rewrites how much of one payment is applied to invoices. */
export async function syncPayment(tx: Tx, paymentId: string): Promise<void> {
  const allocatedAmount = await effectiveAllocatedAmount(tx, paymentId);
  await tx.payment.update({ where: { id: paymentId }, data: { allocatedAmount } });
}

/**
 * The money a party holds as an advance.
 *
 * It is the sum of the payments of the party that are not used on a bill yet.
 * For a customer it is money the shop has received and has to give back on
 * the next bill; for a supplier it is money the shop has paid and has to
 * spend on the next purchase.
 */
export async function advanceBalanceOf(
  tx: Tx,
  partyType: 'CUSTOMER' | 'SUPPLIER',
  partyId: string | null,
): Promise<number> {
  if (!partyId) return 0;

  const direction = partyType === 'CUSTOMER' ? 'RECEIVE' : 'PAY';
  const payments = await tx.payment.findMany({
    where: {
      direction,
      reversedAt: null,
      ...(partyType === 'CUSTOMER' ? { customerId: partyId } : { supplierId: partyId }),
    },
    select: { id: true, amount: true },
  });

  let total = 0;
  for (const payment of payments) {
    const allocated = await effectiveAllocatedAmount(tx, payment.id);
    total += Number(payment.amount) - allocated;
  }

  return round2(total);
}

/**
 * Rewrites the closing balance of a customer or a supplier.
 *
 * The balance is kept in the party row so the list of customers does not have
 * to add up all the invoices every time it is opened. It is always the same
 * number as the sum of the open invoices, because both are written in the
 * same transaction.
 *
 * The advance of the party is kept next to it. It is the money of the party
 * that is not used on a bill yet, so it is shown on its own line in the
 * khata and never mixed with what the party owes.
 */
export async function syncPartyBalance(
  tx: Tx,
  partyType: 'CUSTOMER' | 'SUPPLIER',
  partyId: string | null,
): Promise<void> {
  if (!partyId) return;

  const advanceBalance = await advanceBalanceOf(tx, partyType, partyId);

  if (partyType === 'CUSTOMER') {
    const customer = await tx.customer.findUnique({
      where: { id: partyId },
      select: { openingBalance: true },
    });
    if (!customer) return;

    const aggregate = await tx.sale.aggregate({
      where: { customerId: partyId, status: 'COMPLETED' },
      _sum: { balance: true },
    });

    await tx.customer.update({
      where: { id: partyId },
      data: {
        balance: Number(customer.openingBalance) + Number(aggregate._sum.balance ?? 0),
        advanceBalance,
      },
    });
    return;
  }

  const supplier = await tx.supplier.findUnique({
    where: { id: partyId },
    select: { openingBalance: true },
  });
  if (!supplier) return;

  const aggregate = await tx.purchase.aggregate({
    where: { supplierId: partyId, status: 'COMPLETED' },
    _sum: { balance: true },
  });

  await tx.supplier.update({
    where: { id: partyId },
    data: {
      balance: Number(supplier.openingBalance) + Number(aggregate._sum.balance ?? 0),
      advanceBalance,
    },
  });
}

  const supplier = await tx.supplier.findUnique({
    where: { id: partyId },
    select: { openingBalance: true },
  });
  if (!supplier) return;

  const aggregate = await tx.purchase.aggregate({
    where: { supplierId: partyId, status: 'COMPLETED' },
    _sum: { balance: true },
  });

  await tx.supplier.update({
    where: { id: partyId },
    data: {
      balance: Number(supplier.openingBalance) + Number(aggregate._sum.balance ?? 0),
    },
  });
}
