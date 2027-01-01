/**
 * Advances: the money of a party that is not used on a bill yet.
 *
 * A customer that pays more than the bill of the day leaves the extra money
 * with the shop. That money is an advance: it is shown on its own line in the
 * khata and it is used automatically on the oldest bill that is still open.
 *
 * The same happens the other way round: when the shop pays a supplier more
 * than the bills of the day, the extra money is an advance of the supplier
 * and it is used on the next purchase.
 *
 * Using an advance never moves the cash a second time. The money only moves
 * from the advance account of the party to the account of the bill.
 */
import {
  advanceBalanceOf,
  effectiveAllocatedAmount,
  syncInvoice,
  syncPartyBalance,
} from './settlement.js';
import { postAdvanceApplication, ensurePaymentPosted } from './accounting-posting.service.js';
import { round2 } from './accounting.service.js';
import type { Tx } from './settlement.js';

/** Which party the advance belongs to. */
export type AdvanceKind = 'CUSTOMER' | 'SUPPLIER';

/** One invoice of the party that is still open. */
interface OpenInvoice {
  kind: 'SALE' | 'PURCHASE';
  id: string;
  reference: string;
  /** What is still owed on the invoice. */
  outstanding: number;
}

/** One payment of the party that still holds money that is not used yet. */
interface AdvanceSource {
  paymentId: string;
  number: string;
  amount: number;
  method: string;
  customerId: string | null;
  supplierId: string | null;
  paidAt: Date;
  remaining: number;
}

/** The payments of the party that still hold money that is not used yet. */
async function advanceSources(
  tx: Tx,
  kind: AdvanceKind,
  partyId: string,
): Promise<AdvanceSource[]> {
  const direction = kind === 'CUSTOMER' ? 'RECEIVE' : 'PAY';
  const payments = await tx.payment.findMany({
    where: {
      direction,
      reversedAt: null,
      ...(kind === 'CUSTOMER' ? { customerId: partyId } : { supplierId: partyId }),
    },
    orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      number: true,
      amount: true,
      method: true,
      customerId: true,
      supplierId: true,
      paidAt: true,
    },
  });

  const sources: AdvanceSource[] = [];
  for (const payment of payments) {
    const allocated = await effectiveAllocatedAmount(tx, payment.id);
    const remaining = round2(Number(payment.amount) - allocated);
    if (remaining <= 0.001) continue;
    sources.push({
      paymentId: payment.id,
      number: payment.number,
      amount: Number(payment.amount),
      method: payment.method,
      customerId: payment.customerId,
      supplierId: payment.supplierId,
      paidAt: payment.paidAt,
      remaining,
    });
  }

  return sources;
}

/** The bills of the party that are still open, the oldest one first. */
async function openInvoices(tx: Tx, kind: AdvanceKind, partyId: string): Promise<OpenInvoice[]> {
  if (kind === 'CUSTOMER') {
    const sales = await tx.sale.findMany({
      where: { customerId: partyId, status: 'COMPLETED' },
      orderBy: [{ createdAt: 'asc' }, { invoiceNumber: 'asc' }],
      select: {
        id: true,
        invoiceNumber: true,
        total: true,
        creditedAmount: true,
        paidAmount: true,
      },
    });

    return sales.map((sale) => ({
      kind: 'SALE' as const,
      id: sale.id,
      reference: sale.invoiceNumber,
      outstanding: round2(
        Number(sale.total) - Number(sale.creditedAmount) - Number(sale.paidAmount),
      ),
    }));
  }

  const purchases = await tx.purchase.findMany({
    where: { supplierId: partyId, status: 'COMPLETED' },
    orderBy: [{ createdAt: 'asc' }, { referenceNumber: 'asc' }],
    select: {
      id: true,
      referenceNumber: true,
      total: true,
      creditedAmount: true,
      paidAmount: true,
    },
  });

  return purchases.map((purchase) => ({
    kind: 'PURCHASE' as const,
    id: purchase.id,
    reference: purchase.referenceNumber,
    outstanding: round2(
      Number(purchase.total) - Number(purchase.creditedAmount) - Number(purchase.paidAmount),
    ),
  }));
}

/**
 * Uses the advances of the party on the bills that are still open.
 *
 * The oldest advance is used first and it goes on the oldest bill that is
 * still open, so the customer never pays twice for the same bill and the
 * oldest debt is settled first.
 *
 * The payments that are listed in `options.excludePaymentId` are left alone,
 * so a payment that is being written right now can be handled on its own.
 */
export async function applyAdvances(
  tx: Tx,
  kind: AdvanceKind,
  partyId: string | null,
  options: { excludePaymentId?: string } = {},
): Promise<void> {
  if (!partyId) return;

  const sources = await advanceSources(tx, kind, partyId);
  const usable = sources.filter((source) => source.paymentId !== options.excludePaymentId);
  if (usable.length === 0) return;

  const invoices = await openInvoices(tx, kind, partyId);
  if (invoices.length === 0) return;

  await useAdvances(tx, kind, partyId, usable, invoices);
}

/**
 * Uses the money of one payment that is not used yet on the bills that are
 * still open.
 */
export async function applyPaymentAdvance(
  tx: Tx,
  kind: AdvanceKind,
  partyId: string | null,
  paymentId: string,
): Promise<void> {
  if (!partyId) return;

  const sources = await advanceSources(tx, kind, partyId);
  const usable = sources.filter((source) => source.paymentId === paymentId);
  if (usable.length === 0) return;

  const invoices = await openInvoices(tx, kind, partyId);
  if (invoices.length === 0) return;

  await useAdvances(tx, kind, partyId, usable, invoices);
}

/** Writes the allocations and the entries of the advances that are used. */
async function useAdvances(
  tx: Tx,
  kind: AdvanceKind,
  partyId: string,
  sources: AdvanceSource[],
  invoices: OpenInvoice[],
): Promise<void> {
  const touched = new Set<string>();

  for (const source of sources) {
    let remaining = source.remaining;

    // The money of the advance is written to the book before it is used on a
    // bill, so the book always says where the money came from.
    await ensurePaymentPosted(tx, {
      id: source.paymentId,
      number: source.number,
      direction: kind === 'CUSTOMER' ? 'RECEIVE' : 'PAY',
      amount: source.amount,
      method: source.method,
      customerId: source.customerId,
      supplierId: source.supplierId,
      paidAt: source.paidAt,
      allocated: round2(source.amount - source.remaining),
      unallocated: source.remaining,
    });

    for (const invoice of invoices) {
      if (remaining <= 0.001) break;
      if (invoice.outstanding <= 0.001) continue;

      const amount = round2(Math.min(remaining, invoice.outstanding));
      if (amount <= 0.001) continue;

      const allocation = await tx.paymentAllocation.create({
        data: {
          paymentId: source.paymentId,
          saleId: invoice.kind === 'SALE' ? invoice.id : null,
          purchaseId: invoice.kind === 'PURCHASE' ? invoice.id : null,
          amount,
        },
      });

      await postAdvanceApplication(tx, {
        allocationId: allocation.id,
        kind,
        partyId,
        amount,
        date: new Date(),
        memo:
          kind === 'CUSTOMER'
            ? `Advance ${source.number} used on invoice ${invoice.reference}`
            : `Advance ${source.number} used on purchase ${invoice.reference}`,
      });

      remaining = round2(remaining - amount);
      invoice.outstanding = round2(invoice.outstanding - amount);
      touched.add(`${invoice.kind}:${invoice.id}`);
    }
  }

  // The invoices and the balance of the party are rewritten from the new
  // allocations, in the same transaction.
  for (const key of touched) {
    const [invoiceKind, invoiceId] = key.split(':');
    if (!invoiceId) continue;
    await syncInvoice(tx, invoiceKind as 'SALE' | 'PURCHASE', invoiceId);
  }

  await syncPartyBalance(tx, kind, partyId);
}
