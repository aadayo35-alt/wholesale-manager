/**
 * Payment numbering.
 *
 * Kept in its own module so the sales and purchase services can create the
 * opening payment of an invoice (the amount received at the counter) with the
 * same numbering scheme as the payments service, without importing it.
 */
import { prisma } from '../lib/prisma.js';

export async function nextPaymentNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `PAY-${year}-`;
  const last = await prisma.payment.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: 'desc' },
    select: { number: true },
  });

  const lastSequence = last ? Number.parseInt(last.number.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSequence + 1).padStart(4, '0')}`;
}
