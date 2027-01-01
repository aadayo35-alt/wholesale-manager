/**
 * Payments service.
 *
 * A payment records money received from a customer or money paid to a supplier.
 * Payments are the building block of the ledger: an invoice creates the
 * obligation, a payment settles it (fully or partially).
 *
 * A payment can settle several invoices at once, and an invoice can be settled
 * by several payments. That link is written down as allocations. The money
 * that is not allocated stays on the account as an advance, and can be
 * allocated later when the invoice is made.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { effectiveTotal } from './invoice-balance.js';
import { nextPaymentNumber } from './payment-numbers.js';
import {
  effectiveAllocatedAmount,
  syncInvoice,
  syncPayment,
  syncPartyBalance,
} from './settlement.js';
import { ensureChartOfAccounts, round2 } from './accounting.service.js';
import {
  ensurePaymentPosted,
  postAdvanceApplication,
  postPayment,
  reverseSource,
  sourceIdOf,
  type AdvanceKind,
} from './accounting-posting.service.js';
import type { PaymentDirection, PaymentMethod } from '@wholesale/constants';
import type { OpenInvoice, Payment } from '@wholesale/types';

export interface PaymentAllocationInput {
  saleId?: string | null;
  purchaseId?: string | null;
  amount: number;
}

export interface PaymentInput {
  direction: PaymentDirection;
  amount: number;
  method: PaymentMethod;
  saleId?: string | null;
  purchaseId?: string | null;
  customerId?: string | null;
  supplierId?: string | null;
  /** How the money is spread over the invoices it settles. */
  allocations?: PaymentAllocationInput[];
  reference?: string | null;
  notes?: string | null;
  paidAt?: Date | null;
}

const paymentInclude = {
  sale: { select: { invoiceNumber: true } },
  purchase: { select: { referenceNumber: true } },
  customer: { select: { name: true } },
  supplier: { select: { name: true } },
  allocations: {
    include: {
      sale: { select: { invoiceNumber: true } },
      purchase: { select: { referenceNumber: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
} as const;

type PaymentRecord = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

function mapPayment(payment: PaymentRecord): Payment {
  return {
    id: payment.id,
    number: payment.number,
    direction: payment.direction as PaymentDirection,
    amount: Number(payment.amount),
    allocatedAmount: Number(payment.allocatedAmount),
    unallocatedAmount: Number(payment.amount) - Number(payment.allocatedAmount),
    method: payment.method as PaymentMethod,
    reference: payment.reference,
    notes: payment.notes,
    saleId: payment.saleId,
    invoiceNumber: payment.sale?.invoiceNumber ?? null,
    purchaseId: payment.purchaseId,
    purchaseReference: payment.purchase?.referenceNumber ?? null,
    customerId: payment.customerId,
    customerName: payment.customer?.name ?? null,
    supplierId: payment.supplierId,
    supplierName: payment.supplier?.name ?? null,
    allocations: payment.allocations.map((allocation) => ({
      id: allocation.id,
      paymentId: allocation.paymentId,
      saleId: allocation.saleId,
      invoiceNumber: allocation.sale?.invoiceNumber ?? null,
      purchaseId: allocation.purchaseId,
      purchaseReference: allocation.purchase?.referenceNumber ?? null,
      amount: Number(allocation.amount),
      createdAt: allocation.createdAt.toISOString(),
    })),
    reversedAt: payment.reversedAt ? payment.reversedAt.toISOString() : null,
    reversalReason: payment.reversalReason,
    paidAt: payment.paidAt.toISOString(),
    createdAt: payment.createdAt.toISOString(),
  };
}

export async function listPayments(options: {
  page: number;
  pageSize: number;
  search?: string;
  direction?: PaymentDirection;
}): Promise<{ items: Payment[]; total: number; page: number; pageSize: number; totalPages: number }> {
  const where: Record<string, unknown> = {};

  if (options.search) {
    where.OR = [
      { number: { contains: options.search, mode: 'insensitive' } },
      { reference: { contains: options.search, mode: 'insensitive' } },
      { customer: { name: { contains: options.search, mode: 'insensitive' } } },
      { supplier: { name: { contains: options.search, mode: 'insensitive' } } },
    ];
  }

  if (options.direction) {
    where.direction = options.direction;
  }

  const [total, payments] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      include: paymentInclude,
      orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  return {
    items: payments.map(mapPayment),
    total,
    page: options.page,
    pageSize: options.pageSize,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function getPayment(id: string): Promise<Payment> {
  const payment = await prisma.payment.findUnique({ where: { id }, include: paymentInclude });
  if (!payment) throw AppError.notFound('Payment not found');
  return mapPayment(payment);
}

/* -------------------------------------------------------------------------- */
/* Allocations                                                                 */
/* -------------------------------------------------------------------------- */

/** One invoice that a part of the money settles. */
interface AllocationTarget {
  kind: 'SALE' | 'PURCHASE';
  id: string;
  reference: string;
  outstanding: number;
}

/**
 * Turns the request into the list of invoices the money settles.
 *
 * A payment that names a single invoice (the old way) is treated as a payment
 * that settles that invoice.
 */
function normalizeAllocations(input: PaymentInput): PaymentAllocationInput[] {
  if (input.allocations && input.allocations.length > 0) return input.allocations;
  if (input.saleId) return [{ saleId: input.saleId, amount: input.amount }];
  if (input.purchaseId) return [{ purchaseId: input.purchaseId, amount: input.amount }];
  return [];
}

/**
 * Checks the invoices a payment settles.
 *
 * The invoice has to be open, it has to belong to the party of the payment
 * and the money may not be more than what is still owed on it. The sum of the
 * parts that point at the same invoice is checked as well, so one invoice
 * cannot be settled twice by the same request.
 */
async function resolveTargets(
  tx: Prisma.TransactionClient,
  allocations: PaymentAllocationInput[],
  direction: PaymentDirection,
  party: { customerId: string | null; supplierId: string | null },
): Promise<{ targets: AllocationTarget[]; customerId: string | null; supplierId: string | null }> {
  let customerId = party.customerId;
  let supplierId = party.supplierId;
  const targets: AllocationTarget[] = [];

  for (const allocation of allocations) {
    const amount = Number(allocation.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw AppError.badRequest('Every allocation must be greater than zero');
    }

    if (allocation.saleId) {
      if (direction !== 'RECEIVE') {
        throw AppError.badRequest('A supplier payment cannot settle an invoice');
      }
      const sale = await tx.sale.findUnique({ where: { id: allocation.saleId } });
      if (!sale) throw AppError.notFound('Sale not found');
      if (sale.status === 'CANCELLED') {
        throw AppError.conflict(`Invoice ${sale.invoiceNumber} is cancelled`);
      }
      if (customerId && sale.customerId && customerId !== sale.customerId) {
        throw AppError.badRequest('The invoice belongs to a different customer');
      }
      customerId = customerId ?? sale.customerId;
      targets.push({
        kind: 'SALE',
        id: sale.id,
        reference: sale.invoiceNumber,
        outstanding: outstandingOf(sale),
      });
      continue;
    }

    if (allocation.purchaseId) {
      if (direction !== 'PAY') {
        throw AppError.badRequest('A customer receipt cannot settle a purchase');
      }
      const purchase = await tx.purchase.findUnique({ where: { id: allocation.purchaseId } });
      if (!purchase) throw AppError.notFound('Purchase not found');
      if (purchase.status === 'CANCELLED') {
        throw AppError.conflict(`Purchase ${purchase.referenceNumber} is cancelled`);
      }
      if (supplierId && purchase.supplierId && supplierId !== purchase.supplierId) {
        throw AppError.badRequest('The purchase belongs to a different supplier');
      }
      supplierId = supplierId ?? purchase.supplierId;
      targets.push({
        kind: 'PURCHASE',
        id: purchase.id,
        reference: purchase.referenceNumber,
        outstanding: outstandingOf(purchase),
      });
      continue;
    }

    throw AppError.badRequest('Select the invoice this part of the money settles');
  }

  // The money may not settle more than what is still owed on an invoice.
  // The parts that point at the same invoice are added up first, so an
  // invoice that is named twice is only checked once.
  const perInvoice = new Map<string, number>();
  for (const allocation of allocations) {
    const key = allocation.saleId ? `SALE:${allocation.saleId}` : `PURCHASE:${allocation.purchaseId}`;
    perInvoice.set(key, (perInvoice.get(key) ?? 0) + Number(allocation.amount));
  }

  const checked = new Set<string>();
  for (const target of targets) {
    const key = `${target.kind}:${target.id}`;
    if (checked.has(key)) continue;
    checked.add(key);
    const wanted = perInvoice.get(key) ?? 0;
    if (wanted - target.outstanding > 0.001) {
      throw AppError.conflict(
        `Payment exceeds the outstanding balance of ${target.reference} (${target.outstanding.toFixed(2)})`,
      );
    }
  }

  return { targets, customerId, supplierId };
}

export async function createPayment(input: PaymentInput, userId: string | null): Promise<Payment> {
  const number = await nextPaymentNumber();
  const paidAt = input.paidAt ?? new Date();
  const allocations = normalizeAllocations(input);

  const paymentId = await prisma.$transaction(async (tx) => {
    // The book of the shop is written in the same transaction as the payment,
    // so the money, the khata and the ledger always agree. If the ledger
    // refuses the entry, the whole payment is rolled back with it.
    await ensureChartOfAccounts(tx);

    const { targets, customerId, supplierId } = await resolveTargets(tx, allocations, input.direction, {
      customerId: input.customerId ?? null,
      supplierId: input.supplierId ?? null,
    });

    const allocatedTotal = allocations.reduce((sum, entry) => sum + Number(entry.amount), 0);

    // The parts of a payment may never be more than the payment itself.
    if (allocatedTotal - input.amount > 0.001) {
      throw AppError.badRequest('The allocated amounts are more than the payment');
    }

    if (input.direction === 'RECEIVE' && !customerId) {
      throw AppError.badRequest('Select the customer this payment was received from');
    }
    if (input.direction === 'PAY' && !supplierId) {
      throw AppError.badRequest('Select the supplier this payment was made to');
    }

    const saleIds = targets.filter((target) => target.kind === 'SALE').map((target) => target.id);
    const purchaseIds = targets
      .filter((target) => target.kind === 'PURCHASE')
      .map((target) => target.id);

    const created = await tx.payment.create({
      data: {
        number,
        direction: input.direction,
        amount: input.amount,
        allocatedAmount: allocatedTotal,
        method: input.method,
        // The single invoice fields are kept for the lists, but they only
        // point at an invoice when the payment settles exactly one.
        saleId: saleIds.length === 1 ? saleIds[0] : null,
        purchaseId: purchaseIds.length === 1 ? purchaseIds[0] : null,
        customerId,
        supplierId,
        userId,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        paidAt,
      },
    });

    for (const allocation of allocations) {
      await tx.paymentAllocation.create({
        data: {
          paymentId: created.id,
          saleId: allocation.saleId ?? null,
          purchaseId: allocation.purchaseId ?? null,
          amount: Number(allocation.amount),
        },
      });
    }

    // The money moves the cash or the bank of the shop. The part that is
    // used on bills settles what the party owes; the rest stays on the
    // account of the party as an advance.
    await postPayment(tx, {
      id: created.id,
      number: created.number,
      direction: input.direction,
      amount: Number(input.amount),
      method: input.method,
      customerId,
      supplierId,
      paidAt: created.paidAt,
      allocated: round2(allocatedTotal),
      unallocated: round2(Number(input.amount) - allocatedTotal),
    });

    // The invoices and the balance of the party are rewritten from the
    // allocations, in the same transaction.
    const touched = new Set<string>();
    for (const target of targets) {
      const key = `${target.kind}:${target.id}`;
      if (touched.has(key)) continue;
      touched.add(key);
      await syncInvoice(tx, target.kind, target.id);
    }

    await syncPartyBalance(tx, 'CUSTOMER', customerId);
    await syncPartyBalance(tx, 'SUPPLIER', supplierId);

    return created.id;
  });

  const created = await getPayment(paymentId);

  broadcast(events.PAYMENT_CREATED, {
    id: created.id,
    number: created.number,
    amount: created.amount,
    direction: created.direction,
  });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'payment' });

  return created;
}

/**
 * Spreads the money of a payment that was received earlier over the invoices
 * it settles now.
 */
export async function allocatePayment(
  paymentId: string,
  allocations: PaymentAllocationInput[],
): Promise<Payment> {
  if (allocations.length === 0) {
    throw AppError.badRequest('Add at least one invoice');
  }

  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw AppError.notFound('Payment not found');
    if (payment.reversedAt) {
      throw AppError.conflict('This payment was reversed and cannot be allocated');
    }

    const alreadyAllocated = await effectiveAllocatedAmount(tx, payment.id);
    const available = round2(Number(payment.amount) - alreadyAllocated);
    const wanted = allocations.reduce((sum, entry) => sum + Number(entry.amount), 0);
    if (wanted - available > 0.001) {
      throw AppError.conflict(
        `Only ${available.toFixed(2)} of this payment is still free to be allocated`,
      );
    }

    const { targets } = await resolveTargets(tx, allocations, payment.direction as PaymentDirection, {
      customerId: payment.customerId,
      supplierId: payment.supplierId,
    });

    // The money of the payment has to be in the book before it can be used on
    // a bill: the cash moves to the advance account of the party first, and
    // only then from the advance account to the bill.
    await ensureChartOfAccounts(tx);
    await ensurePaymentPosted(tx, {
      id: payment.id,
      number: payment.number,
      direction: payment.direction as 'RECEIVE' | 'PAY',
      amount: Number(payment.amount),
      method: payment.method,
      customerId: payment.customerId,
      supplierId: payment.supplierId,
      paidAt: payment.paidAt,
      allocated: round2(alreadyAllocated),
      unallocated: round2(Number(payment.amount) - alreadyAllocated),
    });

    const kind: AdvanceKind = payment.direction === 'RECEIVE' ? 'CUSTOMER' : 'SUPPLIER';
    const partyId = kind === 'CUSTOMER' ? payment.customerId : payment.supplierId;

    for (const [index, allocation] of allocations.entries()) {
      const link = await tx.paymentAllocation.create({
        data: {
          paymentId: payment.id,
          saleId: allocation.saleId ?? null,
          purchaseId: allocation.purchaseId ?? null,
          amount: Number(allocation.amount),
        },
      });

      // The money does not move a second time: it only leaves the advance
      // account of the party and settles what is owed.
      const reference = targets[index]?.reference ?? '';
      await postAdvanceApplication(tx, {
        allocationId: link.id,
        kind,
        partyId,
        amount: Number(allocation.amount),
        date: new Date(),
        memo:
          kind === 'CUSTOMER'
            ? `Advance ${payment.number} used on invoice ${reference}`
            : `Advance ${payment.number} used on purchase ${reference}`,
      });
    }

    const touched = new Set<string>();
    for (const target of targets) {
      const key = `${target.kind}:${target.id}`;
      if (touched.has(key)) continue;
      touched.add(key);
      await syncInvoice(tx, target.kind, target.id);
    }

    await syncPayment(tx, payment.id);
  });

  const updated = await getPayment(paymentId);

  broadcast(events.DASHBOARD_UPDATED, { reason: 'payment_allocated' });

  return updated;
}

/**
 * Reverses a payment.
 *
 * The payment is kept in the book - only the money it settles is given back,
 * so the invoices it paid for are open again.
 */
export async function reversePayment(id: string, reason: string | null = null): Promise<void> {
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { allocations: { select: { saleId: true, purchaseId: true } } },
  });
  if (!payment) throw AppError.notFound('Payment not found');
  if (payment.reversedAt) throw AppError.conflict('This payment is already reversed');

  const memo = `Payment ${payment.number} reversed`;

  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id },
      data: {
        reversedAt: new Date(),
        reversalReason: reason ?? 'Payment reversed',
      },
    });

    // The money that was used on bills goes back to the advance account of
    // the party. Nothing is deleted: a new entry undoes the old one.
    const allocations = await tx.paymentAllocation.findMany({
      where: { paymentId: id },
      select: { id: true },
    });
    for (const allocation of allocations) {
      await reverseSource(tx, 'ALLOCATION', sourceIdOf('ALLOCATION', allocation.id), memo);
    }

    // The entry of the payment itself is undone, so the cash or the bank of
    // the shop gets the money back.
    await reverseSource(tx, 'PAYMENT', sourceIdOf('PAYMENT', id), memo);

    const touched = new Set<string>();
    for (const allocation of payment.allocations) {
      if (allocation.saleId) {
        const key = `SALE:${allocation.saleId}`;
        if (touched.has(key)) continue;
        touched.add(key);
        await syncInvoice(tx, 'SALE', allocation.saleId);
      }
      if (allocation.purchaseId) {
        const key = `PURCHASE:${allocation.purchaseId}`;
        if (touched.has(key)) continue;
        touched.add(key);
        await syncInvoice(tx, 'PURCHASE', allocation.purchaseId);
      }
    }

    await syncPartyBalance(tx, 'CUSTOMER', payment.customerId);
    await syncPartyBalance(tx, 'SUPPLIER', payment.supplierId);
  });

  broadcast(events.DASHBOARD_UPDATED, { reason: 'payment_reversed' });
}

/**
 * The invoices a payment can be spread over: the ones that still have money
 * owed on them.
 */
export async function listOpenInvoices(options: {
  customerId?: string | null;
  supplierId?: string | null;
  direction?: PaymentDirection | null;
  limit: number;
}): Promise<OpenInvoice[]> {
  const invoices: OpenInvoice[] = [];

  const wantSales =
    !options.direction || options.direction === 'RECEIVE';
  const wantPurchases = !options.direction || options.direction === 'PAY';

  if (wantSales) {
    const sales = await prisma.sale.findMany({
      where: {
        status: 'COMPLETED',
        ...(options.customerId ? { customerId: options.customerId } : {}),
      },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    for (const sale of sales) {
      const outstanding = outstandingOf(sale);
      if (outstanding <= 0.001) continue;
      invoices.push({
        id: sale.id,
        kind: 'SALE',
        reference: sale.invoiceNumber,
        partyId: sale.customerId,
        partyName: sale.customer?.name ?? null,
        total: Number(sale.total),
        paidAmount: Number(sale.paidAmount),
        balance: outstanding,
        createdAt: sale.createdAt.toISOString(),
      });
    }
  }

  if (wantPurchases) {
    const purchases = await prisma.purchase.findMany({
      where: {
        status: 'COMPLETED',
        ...(options.supplierId ? { supplierId: options.supplierId } : {}),
      },
      include: { supplier: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    for (const purchase of purchases) {
      const outstanding = outstandingOf(purchase);
      if (outstanding <= 0.001) continue;
      invoices.push({
        id: purchase.id,
        kind: 'PURCHASE',
        reference: purchase.referenceNumber,
        partyId: purchase.supplierId,
        partyName: purchase.supplier?.name ?? null,
        total: Number(purchase.total),
        paidAmount: Number(purchase.paidAmount),
        balance: outstanding,
        createdAt: purchase.createdAt.toISOString(),
      });
    }
  }

  invoices.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return invoices.slice(0, options.limit);
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

/** The money that is still owed on an invoice. */
function outstandingOf(invoice: {
  total: unknown;
  creditedAmount: unknown;
  paidAmount: unknown;
}): number {
  return (
    effectiveTotal({
      total: Number(invoice.total),
      creditedAmount: Number(invoice.creditedAmount),
      paidAmount: Number(invoice.paidAmount),
    }) - Number(invoice.paidAmount)
  );
}
