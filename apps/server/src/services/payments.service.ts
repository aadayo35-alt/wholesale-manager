/**
 * Payments service.
 *
 * A payment records money received from a customer or money paid to a supplier.
 * Payments are the building block of the ledger: an invoice creates the
 * obligation, a payment settles it (fully or partially).
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { balanceOf, paymentStatusOf } from './invoice-balance.js';
import { nextPaymentNumber } from './payment-numbers.js';
import type { PaymentDirection, PaymentMethod } from '@wholesale/constants';
import type { Payment } from '@wholesale/types';

export interface PaymentInput {
  direction: PaymentDirection;
  amount: number;
  method: PaymentMethod;
  saleId?: string | null;
  purchaseId?: string | null;
  customerId?: string | null;
  supplierId?: string | null;
  reference?: string | null;
  notes?: string | null;
  paidAt?: Date | null;
}

function mapPayment(payment: {
  id: string;
  number: string;
  direction: string;
  amount: unknown;
  allocatedAmount: unknown;
  method: string;
  reference: string | null;
  notes: string | null;
  saleId: string | null;
  purchaseId: string | null;
  customerId: string | null;
  supplierId: string | null;
  reversedAt: Date | null;
  reversalReason: string | null;
  paidAt: Date;
  createdAt: Date;
  sale?: { invoiceNumber: string } | null;
  purchase?: { referenceNumber: string } | null;
  customer?: { name: string } | null;
  supplier?: { name: string } | null;
}): Payment {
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
    reversedAt: payment.reversedAt ? payment.reversedAt.toISOString() : null,
    reversalReason: payment.reversalReason,
    paidAt: payment.paidAt.toISOString(),
    createdAt: payment.createdAt.toISOString(),
  };
}

const paymentInclude = {
  sale: { select: { invoiceNumber: true } },
  purchase: { select: { referenceNumber: true } },
  customer: { select: { name: true } },
  supplier: { select: { name: true } },
} as const;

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

export async function createPayment(input: PaymentInput, userId: string | null): Promise<Payment> {
  const number = await nextPaymentNumber();
  const paidAt = input.paidAt ?? new Date();

  const payment = await prisma.$transaction(async (tx) => {
    // The linked invoice decides who the money belongs to, so it is resolved
    // from the invoice rather than trusted from the request body.
    let customerId = input.customerId ?? null;
    let supplierId = input.supplierId ?? null;
    let saleId = input.saleId ?? null;
    let purchaseId = input.purchaseId ?? null;

    if (saleId) {
      const sale = await tx.sale.findUnique({ where: { id: saleId } });
      if (!sale) throw AppError.notFound('Sale not found');
      if (input.direction === 'RECEIVE') {
        customerId = sale.customerId;
      }
    }

    if (purchaseId) {
      const purchase = await tx.purchase.findUnique({ where: { id: purchaseId } });
      if (!purchase) throw AppError.notFound('Purchase not found');
      if (input.direction === 'PAY') {
        supplierId = purchase.supplierId;
      }
    }

    if (input.direction === 'RECEIVE' && !customerId) {
      throw AppError.badRequest('Select the customer this payment was received from');
    }
    if (input.direction === 'PAY' && !supplierId) {
      throw AppError.badRequest('Select the supplier this payment was made to');
    }

    // The payment must not settle more than what is still outstanding.
    if (saleId) {
      const sale = await tx.sale.findUnique({ where: { id: saleId } });
      if (sale) {
        const outstanding = Number(sale.balance);
        if (input.amount - outstanding > 0.001) {
          throw AppError.conflict(
            `Payment exceeds the outstanding balance of ${sale.invoiceNumber} (${outstanding.toFixed(2)})`,
          );
        }
      }
    }

    if (purchaseId) {
      const purchase = await tx.purchase.findUnique({ where: { id: purchaseId } });
      if (purchase) {
        const outstanding = Number(purchase.balance);
        if (input.amount - outstanding > 0.001) {
          throw AppError.conflict(
            `Payment exceeds the outstanding balance of ${purchase.referenceNumber} (${outstanding.toFixed(2)})`,
          );
        }
      }
    }

    const created = await tx.payment.create({
      data: {
        number,
        direction: input.direction,
        amount: input.amount,
        method: input.method,
        saleId,
        purchaseId,
        customerId,
        supplierId,
        userId,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        paidAt,
      },
    });

    // Settle the invoice: increase the paid amount and re-derive the balance
    // and the payment status.
    if (saleId) {
      const sale = await tx.sale.findUnique({ where: { id: saleId } });
      if (sale) {
        const amounts = {
          total: Number(sale.total),
          creditedAmount: Number(sale.creditedAmount),
          paidAmount: Number(sale.paidAmount) + input.amount,
        };
        await tx.sale.update({
          where: { id: saleId },
          data: {
            paidAmount: amounts.paidAmount,
            balance: balanceOf(amounts),
            paymentStatus: paymentStatusOf(amounts),
          },
        });
      }
    }

    if (purchaseId) {
      const purchase = await tx.purchase.findUnique({ where: { id: purchaseId } });
      if (purchase) {
        const amounts = {
          total: Number(purchase.total),
          creditedAmount: Number(purchase.creditedAmount),
          paidAmount: Number(purchase.paidAmount) + input.amount,
        };
        await tx.purchase.update({
          where: { id: purchaseId },
          data: {
            paidAmount: amounts.paidAmount,
            balance: balanceOf(amounts),
            paymentStatus: paymentStatusOf(amounts),
          },
        });
      }
    }

    return created;
  });

  const created = await getPayment(payment.id);

  broadcast(events.PAYMENT_CREATED, {
    id: created.id,
    number: created.number,
    amount: created.amount,
    direction: created.direction,
  });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'payment' });

  return created;
}

/** Deletes a payment and re-opens the balance of the invoice it settled. */
export async function deletePayment(id: string): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { id } });
  if (!payment) throw AppError.notFound('Payment not found');

  await prisma.$transaction(async (tx) => {
    if (payment.saleId) {
      const sale = await tx.sale.findUnique({ where: { id: payment.saleId } });
      if (sale) {
        const amounts = {
          total: Number(sale.total),
          creditedAmount: Number(sale.creditedAmount),
          paidAmount: Math.max(0, Number(sale.paidAmount) - Number(payment.amount)),
        };
        await tx.sale.update({
          where: { id: sale.id },
          data: {
            paidAmount: amounts.paidAmount,
            balance: balanceOf(amounts),
            paymentStatus: paymentStatusOf(amounts),
          },
        });
      }
    }

    if (payment.purchaseId) {
      const purchase = await tx.purchase.findUnique({ where: { id: payment.purchaseId } });
      if (purchase) {
        const amounts = {
          total: Number(purchase.total),
          creditedAmount: Number(purchase.creditedAmount),
          paidAmount: Math.max(0, Number(purchase.paidAmount) - Number(payment.amount)),
        };
        await tx.purchase.update({
          where: { id: purchase.id },
          data: {
            paidAmount: amounts.paidAmount,
            balance: balanceOf(amounts),
            paymentStatus: paymentStatusOf(amounts),
          },
        });
      }
    }

    await tx.payment.delete({ where: { id } });
  });

  broadcast(events.DASHBOARD_UPDATED, { reason: 'payment_deleted' });
}
