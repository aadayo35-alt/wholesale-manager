/**
 * Parties service: customers and suppliers with derived balances.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import type { Customer, Supplier } from '@wholesale/types';

async function nextCode(prefix: string): Promise<string> {
  const last = await prisma.customer.findFirst({
    where: { code: { startsWith: prefix } },
    orderBy: { code: 'desc' },
    select: { code: true },
  });
  const lastSequence = last ? Number.parseInt(last.code.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSequence + 1).padStart(4, '0')}`;
}

/**
 * Sums the outstanding balances of all sales per customer.
 *
 * A grouped aggregate is used instead of loading every sale row for every
 * customer, so the number of rows transferred stays proportional to the
 * number of customers rather than to the number of invoices.
 */
async function outstandingByCustomer(): Promise<Map<string, number>> {
  const grouped = await prisma.sale.groupBy({
    by: ['customerId'],
    _sum: { balance: true },
  });

  const balances = new Map<string, number>();
  for (const row of grouped) {
    if (!row.customerId) continue;
    balances.set(row.customerId, Number(row._sum.balance ?? 0));
  }
  return balances;
}

export async function listCustomers(): Promise<Customer[]> {
  const [customers, outstandingByCustomerId] = await Promise.all([
    prisma.customer.findMany({ orderBy: { name: 'asc' } }),
    outstandingByCustomer(),
  ]);

  return customers.map((customer) => {
    const outstanding = outstandingByCustomerId.get(customer.id) ?? 0;
    return {
      id: customer.id,
      code: customer.code,
      name: customer.name,
      phone: customer.phone,
      address: customer.address,
      openingBalance: Number(customer.openingBalance),
      balance: Number(customer.openingBalance) + outstanding,
      isActive: customer.isActive,
      createdAt: customer.createdAt.toISOString(),
    };
  });
}

export async function createCustomer(input: {
  name: string;
  phone?: string | null;
  address?: string | null;
  openingBalance: number;
  isActive: boolean;
}): Promise<Customer> {
  const code = await nextCode('CUS-');
  const customer = await prisma.customer.create({
    data: {
      code,
      name: input.name,
      phone: input.phone ?? null,
      address: input.address ?? null,
      openingBalance: input.openingBalance,
      isActive: input.isActive,
    },
  });

  return {
    id: customer.id,
    code: customer.code,
    name: customer.name,
    phone: customer.phone,
    address: customer.address,
    openingBalance: Number(customer.openingBalance),
    balance: Number(customer.openingBalance),
    isActive: customer.isActive,
    createdAt: customer.createdAt.toISOString(),
  };
}

async function nextSupplierCode(prefix: string): Promise<string> {
  const last = await prisma.supplier.findFirst({
    where: { code: { startsWith: prefix } },
    orderBy: { code: 'desc' },
    select: { code: true },
  });
  const lastSequence = last ? Number.parseInt(last.code.slice(prefix.length), 10) || 0 : 0;
  return `${prefix}${String(lastSequence + 1).padStart(4, '0')}`;
}

/**
 * Sums the outstanding balances of all purchases per supplier using a grouped
 * aggregate instead of loading every purchase row for every supplier.
 */
async function outstandingBySupplier(): Promise<Map<string, number>> {
  const grouped = await prisma.purchase.groupBy({
    by: ['supplierId'],
    _sum: { balance: true },
  });

  const balances = new Map<string, number>();
  for (const row of grouped) {
    if (!row.supplierId) continue;
    balances.set(row.supplierId, Number(row._sum.balance ?? 0));
  }
  return balances;
}

export async function listSuppliers(): Promise<Supplier[]> {
  const [suppliers, outstandingBySupplierId] = await Promise.all([
    prisma.supplier.findMany({ orderBy: { name: 'asc' } }),
    outstandingBySupplier(),
  ]);

  return suppliers.map((supplier) => {
    const outstanding = outstandingBySupplierId.get(supplier.id) ?? 0;
    return {
      id: supplier.id,
      code: supplier.code,
      name: supplier.name,
      phone: supplier.phone,
      address: supplier.address,
      openingBalance: Number(supplier.openingBalance),
      balance: Number(supplier.openingBalance) + outstanding,
      isActive: supplier.isActive,
      createdAt: supplier.createdAt.toISOString(),
    };
  });
}

export async function createSupplier(input: {
  name: string;
  phone?: string | null;
  address?: string | null;
  openingBalance: number;
  isActive: boolean;
}): Promise<Supplier> {
  const code = await nextSupplierCode('SUP-');
  const supplier = await prisma.supplier.create({
    data: {
      code,
      name: input.name,
      phone: input.phone ?? null,
      address: input.address ?? null,
      openingBalance: input.openingBalance,
      isActive: input.isActive,
    },
  });

  return {
    id: supplier.id,
    code: supplier.code,
    name: supplier.name,
    phone: supplier.phone,
    address: supplier.address,
    openingBalance: Number(supplier.openingBalance),
    balance: Number(supplier.openingBalance),
    isActive: supplier.isActive,
    createdAt: supplier.createdAt.toISOString(),
  };
}

export async function getCustomer(id: string): Promise<Customer> {
  const customer = await prisma.customer.findUnique({ where: { id } });
  if (!customer) throw AppError.notFound('Customer not found');
  return {
    id: customer.id,
    code: customer.code,
    name: customer.name,
    phone: customer.phone,
    address: customer.address,
    openingBalance: Number(customer.openingBalance),
    balance: Number(customer.openingBalance),
    isActive: customer.isActive,
    createdAt: customer.createdAt.toISOString(),
  };
}

/** Updates the editable fields of a customer. */
export async function updateCustomer(
  id: string,
  input: { name?: string; phone?: string | null; address?: string | null; isActive?: boolean },
): Promise<Customer> {
  const existing = await prisma.customer.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('Customer not found');

  const customer = await prisma.customer.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  return { ...(await getCustomer(customer.id)), balance: await customerBalance(customer.id) };
}

/**
 * Deactivates a customer that still has transactions so the history stays
 * intact. A customer without any transaction is removed outright.
 */
export async function deactivateCustomer(id: string): Promise<void> {
  const [customer, saleCount, paymentCount] = await Promise.all([
    prisma.customer.findUnique({ where: { id }, select: { id: true } }),
    prisma.sale.count({ where: { customerId: id } }),
    prisma.payment.count({ where: { customerId: id } }),
  ]);
  if (!customer) throw AppError.notFound('Customer not found');

  if (saleCount === 0 && paymentCount === 0) {
    await prisma.customer.delete({ where: { id } });
    return;
  }

  await prisma.customer.update({ where: { id }, data: { isActive: false } });
}

async function customerBalance(id: string): Promise<number> {
  const [customer, grouped] = await Promise.all([
    prisma.customer.findUnique({ where: { id }, select: { openingBalance: true } }),
    prisma.sale.aggregate({ where: { customerId: id }, _sum: { balance: true } }),
  ]);
  if (!customer) return 0;
  return Number(customer.openingBalance) + Number(grouped._sum.balance ?? 0);
}

/** Updates the editable fields of a supplier. */
export async function updateSupplier(
  id: string,
  input: { name?: string; phone?: string | null; address?: string | null; isActive?: boolean },
): Promise<Supplier> {
  const existing = await prisma.supplier.findUnique({ where: { id } });
  if (!existing) throw AppError.notFound('Supplier not found');

  const supplier = await prisma.supplier.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  return {
    id: supplier.id,
    code: supplier.code,
    name: supplier.name,
    phone: supplier.phone,
    address: supplier.address,
    openingBalance: Number(supplier.openingBalance),
    balance: await supplierBalance(supplier.id),
    isActive: supplier.isActive,
    createdAt: supplier.createdAt.toISOString(),
  };
}

/** Deactivates a supplier that still has transactions, removes an unused one. */
export async function deactivateSupplier(id: string): Promise<void> {
  const [supplier, purchaseCount, paymentCount] = await Promise.all([
    prisma.supplier.findUnique({ where: { id }, select: { id: true } }),
    prisma.purchase.count({ where: { supplierId: id } }),
    prisma.payment.count({ where: { supplierId: id } }),
  ]);
  if (!supplier) throw AppError.notFound('Supplier not found');

  if (purchaseCount === 0 && paymentCount === 0) {
    await prisma.supplier.delete({ where: { id } });
    return;
  }

  await prisma.supplier.update({ where: { id }, data: { isActive: false } });
}

async function supplierBalance(id: string): Promise<number> {
  const [supplier, grouped] = await Promise.all([
    prisma.supplier.findUnique({ where: { id }, select: { openingBalance: true } }),
    prisma.purchase.aggregate({ where: { supplierId: id }, _sum: { balance: true } }),
  ]);
  if (!supplier) return 0;
  return Number(supplier.openingBalance) + Number(grouped._sum.balance ?? 0);
}
