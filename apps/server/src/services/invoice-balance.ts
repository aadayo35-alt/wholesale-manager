/**
 * Invoice balance helpers.
 *
 * An invoice carries three independent amounts:
 *  - `total`           the value of the goods that were invoiced
 *  - `creditedAmount`  the value of the goods that were taken back (returns)
 *  - `paidAmount`      the money that was actually received
 *
 * The balance is what the customer still owes:
 *
 *   balance = total - creditedAmount - paidAmount
 *
 * A return therefore lowers the outstanding balance (the invoice becomes
 * smaller), while a payment lowers it as well. The payment status is derived
 * from the same numbers so the badge and the balance can never disagree.
 */
import type { PaymentStatus } from '@wholesale/constants';

export interface InvoiceAmounts {
  total: number;
  creditedAmount: number;
  paidAmount: number;
}

/** The part of the invoice that is still chargeable after the returns. */
export function effectiveTotal(amounts: InvoiceAmounts): number {
  return Math.max(0, amounts.total - amounts.creditedAmount);
}

/** What the customer still owes on this invoice. */
export function balanceOf(amounts: InvoiceAmounts): number {
  // A negative balance means the customer is in credit - for example when the
  // goods were returned after the invoice was already paid in full.
  return effectiveTotal(amounts) - amounts.paidAmount;
}

/** Derives the payment status from the invoice amounts. */
export function paymentStatusOf(amounts: InvoiceAmounts): PaymentStatus {
  const chargeable = effectiveTotal(amounts);
  const paid = amounts.paidAmount;

  if (chargeable <= 0) return 'PAID';
  if (paid <= 0) return 'UNPAID';
  if (paid + 0.001 >= chargeable) return 'PAID';
  return 'PARTIAL';
}
