/**
 * Ledger service.
 *
 * Builds the statement of account for a customer or a supplier by combining
 * invoices, returns and payments into a running balance.
 *
 * Sign convention:
 * - Customer: an invoice increases what the customer owes (debit), a payment
 *   reduces it (credit).
 * - Supplier: a purchase increases what we owe (credit), a payment reduces it
 *   (debit).
 *
 * Only the money that is applied to an invoice is shown as a payment. An
 * advance that is not applied to anything yet does not change what a party
 * owes, so it does not belong in the statement of account.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import type { LedgerEntry, LedgerEntryType, PartyLedger } from '@wholesale/types';

export interface LedgerOptions {
  partyId: string;
  from?: Date | null;
  to?: Date | null;
  entryType?: LedgerEntryType | null;
}

interface RawEntry {
  date: Date;
  type: LedgerEntry['type'];
  reference: string;
  description: string;
  debit: number;
  credit: number;
}

export async function getCustomerLedger(options: LedgerOptions): Promise<PartyLedger> {
  const customer = await prisma.customer.findUnique({ where: { id: options.partyId } });
  if (!customer) throw AppError.notFound('Customer not found');

  const dateFilter = buildDateFilter(options.from, options.to);
  const paidAtFilter = buildPaidAtFilter(options.from, options.to);

  const [sales, returns, allocations, legacyPayments] = await Promise.all([
    prisma.sale.findMany({
      where: { customerId: customer.id, status: 'COMPLETED', ...dateFilter },
      select: { id: true, invoiceNumber: true, total: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.saleReturn.findMany({
      where: { customerId: customer.id, ...dateFilter },
      select: { id: true, number: true, total: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    // The parts of the payments that are applied to the invoices of this
    // customer.
    prisma.paymentAllocation.groupBy({
      by: ['paymentId'],
      where: {
        sale: { customerId: customer.id, status: 'COMPLETED' },
        payment: { reversedAt: null, ...paidAtFilter },
      },
      _sum: { amount: true },
    }),
    // The payments that were recorded before the allocations existed.
    prisma.payment.findMany({
      where: {
        customerId: customer.id,
        direction: 'RECEIVE',
        reversedAt: null,
        allocations: { none: {} },
        saleId: { not: null },
        ...paidAtFilter,
      },
      select: { id: true, number: true, amount: true, paidAt: true, reference: true },
      orderBy: { paidAt: 'asc' },
    }),
  ]);

  const allocatedPayments = await prisma.payment.findMany({
    where: { id: { in: allocations.map((entry) => entry.paymentId) } },
    select: { id: true, number: true, paidAt: true, reference: true },
  });

  const raw: RawEntry[] = [
    ...sales.map(
      (sale): RawEntry => ({
        date: sale.createdAt,
        type: 'SALE',
        reference: sale.invoiceNumber,
        description: 'Sale invoice',
        // The invoice is shown at its gross value; the credited amount is shown
        // separately as the return entry below.
        debit: Number(sale.total),
        credit: 0,
      }),
    ),
    ...returns.map(
      (entry): RawEntry => ({
        date: entry.createdAt,
        type: 'SALE_RETURN',
        reference: entry.number,
        description: 'Goods returned',
        debit: 0,
        credit: Number(entry.total),
      }),
    ),
    ...allocatedPayments.map((payment): RawEntry => {
      const applied = allocations.find((entry) => entry.paymentId === payment.id);
      return {
        date: payment.paidAt,
        type: 'PAYMENT',
        reference: payment.number,
        description: payment.reference ? `Payment (${payment.reference})` : 'Payment received',
        debit: 0,
        credit: Number(applied?._sum.amount ?? 0),
      };
    }),
    ...legacyPayments.map(
      (payment): RawEntry => ({
        date: payment.paidAt,
        type: 'PAYMENT',
        reference: payment.number,
        description: payment.reference ? `Payment (${payment.reference})` : 'Payment received',
        debit: 0,
        credit: Number(payment.amount),
      }),
    ),
  ]
    .filter((entry) => matchesType(entry.type, options.entryType))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const openingBalance = Number(customer.openingBalance);
  const entries = applyRunningBalance(raw, openingBalance);

  const totalDebit = raw.reduce((sum, entry) => sum + entry.debit, 0);
  const totalCredit = raw.reduce((sum, entry) => sum + entry.credit, 0);

  return {
    partyType: 'CUSTOMER',
    partyId: customer.id,
    partyName: customer.name,
    partyCode: customer.code,
    phone: customer.phone,
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance: closingBalanceOf(entries, openingBalance),
    advanceBalance: Number(customer.advanceBalance),
    entries,
  };
}

export async function getSupplierLedger(options: LedgerOptions): Promise<PartyLedger> {
  const supplier = await prisma.supplier.findUnique({ where: { id: options.partyId } });
  if (!supplier) throw AppError.notFound('Supplier not found');

  const dateFilter = buildDateFilter(options.from, options.to);
  const paidAtFilter = buildPaidAtFilter(options.from, options.to);

  const [purchases, returns, allocations, legacyPayments] = await Promise.all([
    prisma.purchase.findMany({
      where: { supplierId: supplier.id, status: 'COMPLETED', ...dateFilter },
      select: { id: true, referenceNumber: true, total: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.purchaseReturn.findMany({
      where: { supplierId: supplier.id, ...dateFilter },
      select: { id: true, number: true, total: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.paymentAllocation.groupBy({
      by: ['paymentId'],
      where: {
        purchase: { supplierId: supplier.id, status: 'COMPLETED' },
        payment: { reversedAt: null, ...paidAtFilter },
      },
      _sum: { amount: true },
    }),
    prisma.payment.findMany({
      where: {
        supplierId: supplier.id,
        direction: 'PAY',
        reversedAt: null,
        allocations: { none: {} },
        purchaseId: { not: null },
        ...paidAtFilter,
      },
      select: { id: true, number: true, amount: true, paidAt: true, reference: true },
      orderBy: { paidAt: 'asc' },
    }),
  ]);

  const allocatedPayments = await prisma.payment.findMany({
    where: { id: { in: allocations.map((entry) => entry.paymentId) } },
    select: { id: true, number: true, paidAt: true, reference: true },
  });

  const raw: RawEntry[] = [
    ...purchases.map(
      (purchase): RawEntry => ({
        date: purchase.createdAt,
        type: 'PURCHASE',
        reference: purchase.referenceNumber,
        description: 'Purchase bill',
        // Shown at the gross value; the returned goods appear as the separate
        // return entry below.
        debit: 0,
        credit: Number(purchase.total),
      }),
    ),
    ...returns.map(
      (entry): RawEntry => ({
        date: entry.createdAt,
        type: 'PURCHASE_RETURN',
        reference: entry.number,
        description: 'Goods returned to supplier',
        debit: Number(entry.total),
        credit: 0,
      }),
    ),
    ...allocatedPayments.map((payment): RawEntry => {
      const applied = allocations.find((entry) => entry.paymentId === payment.id);
      return {
        date: payment.paidAt,
        type: 'PAYMENT',
        reference: payment.number,
        description: payment.reference ? `Payment (${payment.reference})` : 'Payment made',
        debit: Number(applied?._sum.amount ?? 0),
        credit: 0,
      };
    }),
    ...legacyPayments.map(
      (payment): RawEntry => ({
        date: payment.paidAt,
        type: 'PAYMENT',
        reference: payment.number,
        description: payment.reference ? `Payment (${payment.reference})` : 'Payment made',
        debit: Number(payment.amount),
        credit: 0,
      }),
    ),
  ]
    .filter((entry) => matchesType(entry.type, options.entryType))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const openingBalance = Number(supplier.openingBalance);
  const entries = applyRunningBalance(raw, openingBalance);

  const totalDebit = raw.reduce((sum, entry) => sum + entry.debit, 0);
  const totalCredit = raw.reduce((sum, entry) => sum + entry.credit, 0);

  return {
    partyType: 'SUPPLIER',
    partyId: supplier.id,
    partyName: supplier.name,
    partyCode: supplier.code,
    phone: supplier.phone,
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance: closingBalanceOf(entries, openingBalance),
    advanceBalance: Number(supplier.advanceBalance),
    entries,
  };
}

/** Keeps only the entries of the requested kind. */
function matchesType(type: LedgerEntry['type'], entryType?: LedgerEntryType | null): boolean {
  if (!entryType) return true;
  return type === entryType;
}

/** The last entry holds the closing balance; with no entries it is the opening one. */
function closingBalanceOf(entries: LedgerEntry[], openingBalance: number): number {
  const last = entries[entries.length - 1];
  return last ? last.balance : openingBalance;
}

function buildDateFilter(
  from?: Date | null,
  to?: Date | null,
): { createdAt?: { gte?: Date; lte?: Date } } {
  if (!from && !to) return {};
  const createdAt: { gte?: Date; lte?: Date } = {};
  if (from) createdAt.gte = from;
  if (to) {
    // Include the whole end day when a plain date was supplied.
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    createdAt.lte = end;
  }
  return { createdAt };
}

/** The same filter, but on the day the money was paid. */
function buildPaidAtFilter(
  from?: Date | null,
  to?: Date | null,
): { paidAt?: { gte?: Date; lte?: Date } } {
  const createdAt = buildDateFilter(from, to).createdAt;
  return createdAt ? { paidAt: createdAt } : {};
}

function applyRunningBalance(raw: RawEntry[], openingBalance: number): LedgerEntry[] {
  let balance = openingBalance;
  return raw.map((entry, index) => {
    balance += entry.debit - entry.credit;
    return {
      id: `${entry.type}-${index}`,
      date: entry.date.toISOString(),
      type: entry.type,
      reference: entry.reference,
      description: entry.description,
      debit: entry.debit,
      credit: entry.credit,
      balance: Math.round(balance * 100) / 100,
    };
  });
}
