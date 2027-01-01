/**
 * Sales service - transactional creation of invoices with stock movements.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { broadcast, events } from '../lib/socket.js';
import { balanceOf, paymentStatusOf } from './invoice-balance.js';
import { nextPaymentNumber } from './payment-numbers.js';
import { piecesOf } from './costing.js';
import { syncPartyBalance } from './settlement.js';
import { applyAdvances } from './advances.service.js';
import { postPayment, postSale } from './accounting-posting.service.js';
import { ensureChartOfAccounts, round2 } from './accounting.service.js';
import type { PaymentStatus, SaleStatus } from '@wholesale/constants';
import type { Sale, SaleItem } from '@wholesale/types';

export interface SaleInput {
  customerId?: string | null;
  discount: number;
  paidAmount: number;
  /** How the money was received at the counter ("CASH", "EASYPAISA", ...). */
  paymentMethod?: string | null;
  notes?: string | null;
  items: {
    productId: string;
    quantity: number;
    /** The unit the quantity was entered in ("PIECE", "CARTON", ...). */
    unitLabel?: string;
    unitPrice: number;
    discount: number;
  }[];
}

async function nextInvoiceNumber(prefix: string): Promise<string> {
  const year = new Date().getFullYear();
  const pattern = `${prefix}-${year}-`;
  const last = await prisma.sale.findFirst({
    where: { invoiceNumber: { startsWith: pattern } },
    orderBy: { invoiceNumber: 'desc' },
    select: { invoiceNumber: true },
  });

  const lastSequence = last
    ? Number.parseInt(last.invoiceNumber.slice(pattern.length), 10) || 0
    : 0;

  return `${pattern}${String(lastSequence + 1).padStart(4, '0')}`;
}

export async function listSales(options: { page: number; pageSize: number; search?: string }) {
  // The shop searches an invoice by its number or by the name of the customer
  // it belongs to, because that is what a counter person knows.
  const where = options.search
    ? {
        OR: [
          { invoiceNumber: { contains: options.search, mode: 'insensitive' as const } },
          { customer: { name: { contains: options.search, mode: 'insensitive' as const } } },
        ],
      }
    : {};

  const [total, sales] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  return {
    items: sales.map(
      (sale): Sale => ({
        id: sale.id,
        invoiceNumber: sale.invoiceNumber,
        customerId: sale.customerId,
        customerName: sale.customer?.name ?? null,
        status: sale.status as SaleStatus,
        paymentStatus: sale.paymentStatus as PaymentStatus,
        cancelledAt: sale.cancelledAt ? sale.cancelledAt.toISOString() : null,
        cancelReason: sale.cancelReason,
        subtotal: Number(sale.subtotal),
        discount: Number(sale.discount),
        taxAmount: Number(sale.taxAmount),
        total: Number(sale.total),
        paidAmount: Number(sale.paidAmount),
        creditedAmount: Number(sale.creditedAmount),
        balance: Number(sale.balance),
        createdAt: sale.createdAt.toISOString(),
      }),
    ),
    page: options.page,
    pageSize: options.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function getSale(id: string): Promise<Sale> {
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      customer: { select: { name: true } },
      items: { include: { product: { select: { name: true, sku: true } } } },
    },
  });
  if (!sale) throw AppError.notFound('Sale not found');

  const items: SaleItem[] = sale.items.map((item) => ({
    id: item.id,
    productId: item.productId,
    productName: item.product.name,
    sku: item.product.sku,
    quantity: item.quantity,
    pieceQuantity: item.pieceQuantity,
    unitLabel: item.unitLabel,
    unitPrice: Number(item.unitPrice),
    discount: Number(item.discount),
    taxRate: Number(item.taxRate),
    total: Number(item.total),
    unitCost: Number(item.unitCost),
  }));

  return {
    id: sale.id,
    invoiceNumber: sale.invoiceNumber,
    customerId: sale.customerId,
    customerName: sale.customer?.name ?? null,
    status: sale.status as SaleStatus,
    paymentStatus: sale.paymentStatus as PaymentStatus,
    cancelledAt: sale.cancelledAt ? sale.cancelledAt.toISOString() : null,
    cancelReason: sale.cancelReason,
    subtotal: Number(sale.subtotal),
    discount: Number(sale.discount),
    taxAmount: Number(sale.taxAmount),
    total: Number(sale.total),
    paidAmount: Number(sale.paidAmount),
    creditedAmount: Number(sale.creditedAmount),
    balance: Number(sale.balance),
    createdAt: sale.createdAt.toISOString(),
    items,
  };
}

export async function createSale(input: SaleInput, userId: string | null): Promise<Sale> {
  if (input.items.length === 0) throw AppError.badRequest('Add at least one product to the sale');
  const products = await prisma.product.findMany({
    where: { id: { in: input.items.map((item) => item.productId) } },
  });

  if (products.length !== input.items.length) {
    throw AppError.badRequest('One or more selected products do not exist');
  }

  // The stock is kept in pieces, so the quantity the shopkeeper entered is
  // converted before it is compared with the stock.
  const lines = input.items.map((item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    if (!product) throw AppError.notFound(`Product ${item.productId} not found`);

    const unitLabel = item.unitLabel ?? 'PIECE';
    const pieceQuantity = piecesOf(item.quantity, unitLabel, product.packSize, product.packUnit);

    if (product.stockQuantity < pieceQuantity) {
      throw AppError.conflict(
        `Insufficient stock for ${product.name} (available ${product.stockQuantity} pieces, requested ${pieceQuantity})`,
      );
    }

    return { item, product, unitLabel, pieceQuantity };
  });

  const shop = await prisma.shop.findFirst({ orderBy: { createdAt: 'asc' } });
  const invoiceNumber = await nextInvoiceNumber(shop?.invoicePrefix ?? 'INV');
  const paymentMethod = input.paymentMethod ?? 'CASH';

  const sale = await prisma.$transaction(async (tx) => {
    // The book of the shop is written in the same transaction as the sale, so
    // the invoice, the stock, the money and the ledger always agree. If the
    // ledger refuses an entry, the whole sale is rolled back with it.
    await ensureChartOfAccounts(tx);

    let subtotal = 0;
    let taxAmount = 0;

    const lineItems = lines.map(({ item, product, unitLabel, pieceQuantity }) => {
      const gross = item.quantity * item.unitPrice;
      const net = gross - item.discount;
      const tax = (net * Number(product.taxRate)) / 100;
      subtotal += net;
      taxAmount += tax;
      return {
        productId: item.productId,
        quantity: item.quantity,
        pieceQuantity,
        unitLabel,
        unitPrice: item.unitPrice,
        discount: item.discount,
        taxRate: Number(product.taxRate),
        total: net + tax,
        // The cost of one piece is remembered, so the profit of the invoice
        // is known later even when the price of the product changes.
        unitCost: Number(product.avgCost),
      };
    });

    // The discount can never be more than the goods are worth, so the
    // invoice always has a revenue part and the entry of the sale can be
    // written.
    const discount = Math.min(input.discount, subtotal);
    const total = Math.max(0, subtotal + taxAmount - discount);
    const paidAmount = Math.min(input.paidAmount, total);
    const amounts = { total, creditedAmount: 0, paidAmount };

    const created = await tx.sale.create({
      data: {
        invoiceNumber,
        customerId: input.customerId ?? null,
        userId,
        status: 'COMPLETED',
        paymentStatus: paymentStatusOf(amounts),
        subtotal,
        discount,
        taxAmount,
        total,
        paidAmount,
        balance: balanceOf(amounts),
        notes: input.notes ?? null,
        items: { create: lineItems },
      },
    });

    // The entry of the sale: the customer owes the whole invoice, the tax
    // goes to the tax account and the goods leave the stock at what they
    // cost the shop.
    const cost = round2(
      lineItems.reduce((sum, line) => sum + line.pieceQuantity * line.unitCost, 0),
    );

    await postSale(tx, {
      id: created.id,
      invoiceNumber: created.invoiceNumber,
      customerId: created.customerId,
      total,
      taxAmount,
      cost,
      date: created.createdAt,
    });

    // The amount received at the counter is recorded as a payment, so the
    // customer ledger and the payments list always tell the same story.
    if (paidAmount > 0) {
      const payment = await tx.payment.create({
        data: {
          number: await nextPaymentNumber(),
          direction: 'RECEIVE',
          amount: paidAmount,
          allocatedAmount: paidAmount,
          method: paymentMethod,
          saleId: created.id,
          customerId: created.customerId,
          userId,
          reference: invoiceNumber,
          notes: 'Amount received with the invoice',
        },
      });

      await tx.paymentAllocation.create({
        data: { paymentId: payment.id, saleId: created.id, amount: paidAmount },
      });

      // The money that was received moves the cash or the bank of the shop.
      await postPayment(tx, {
        id: payment.id,
        number: payment.number,
        direction: 'RECEIVE',
        amount: paidAmount,
        method: paymentMethod,
        customerId: created.customerId,
        supplierId: null,
        paidAt: payment.paidAt,
        allocated: paidAmount,
        unallocated: 0,
      });
    }

    for (const { item, product, pieceQuantity } of lines) {
      const updated = await tx.product.update({
        where: { id: item.productId },
        data: { stockQuantity: { decrement: pieceQuantity } },
        select: { stockQuantity: true },
      });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          userId,
          type: 'SALE',
          quantity: -pieceQuantity,
          balanceAfter: updated.stockQuantity,
          reference: invoiceNumber,
          notes: 'Sale',
        },
      });
    }

    // The money the customer paid earlier is used on the oldest invoice that
    // is still open. It is written in the same transaction as the sale, so
    // the khata and the ledger can never disagree about it.
    await applyAdvances(tx, 'CUSTOMER', created.customerId);

    // The balance of the customer is kept in the customer row, so it always
    // says the same as the sum of the open invoices.
    await syncPartyBalance(tx, 'CUSTOMER', created.customerId);

    return created;
  });

  const created = await getSale(sale.id);

  // Tell every connected client that sales and stock have changed.
  broadcast(events.SALE_CREATED, {
    id: created.id,
    invoiceNumber: created.invoiceNumber,
    total: created.total,
  });
  broadcast(events.DASHBOARD_UPDATED, { reason: 'sale' });

  return created;
}
