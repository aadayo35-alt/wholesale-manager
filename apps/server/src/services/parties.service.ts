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

export async function listCustomers(): Promise<Customer[]> {
  const customers = await prisma.customer.findMany({
    orderBy: { name: 'asc' },
    include: {
      sales: { select: { total: true, paidAmount: true, balance: true } },
    },
  });

  return customers.map((customer) => {
    const outstanding = customer.sales.reduce((sum, sale) => sum + Number(sale.balance), 0);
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

export async function listSuppliers(): Promise<Supplier[]> {
  const suppliers = await prisma.supplier.findMany({
    orderBy: { name: 'asc' },
    include: {
      purchases: { select: { total: true, paidAmount: true, balance: true } },
    },
  });

  return suppliers.map((supplier) => {
    const outstanding = supplier.purchases.reduce((sum, purchase) => sum + Number(purchase.balance), 0);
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
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: { sales: { select: { id: true } }, payments: { select: { id: true } } },
  });
  if (!customer) throw AppError.notFound('Customer not found');

  if (customer.sales.length === 0 && customer.payments.length === 0) {
    await prisma.customer.delete({ where: { id } });
    return;
  }

  await prisma.customer.update({ where: { id }, data: { isActive: false } });
}

async function customerBalance(id: string): Promise<number> {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: { sales: { select: { balance: true } } },
  });
  if (!customer) return 0;
  const outstanding = customer.sales.reduce((sum, sale) => sum + Number(sale.balance), 0);
  return Number(customer.openingBalance) + outstanding;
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
  const supplier = await prisma.supplier.findUnique({
    where: { id },
    include: { purchases: { select: { id: true } }, payments: { select: { id: true } } },
  });
  if (!supplier) throw AppError.notFound('Supplier not found');

  if (supplier.purchases.length === 0 && supplier.payments.length === 0) {
    await prisma.supplier.delete({ where: { id } });
    return;
  }

  await prisma.supplier.update({ where: { id }, data: { isActive: false } });
}

async function supplierBalance(id: string): Promise<number> {
  const supplier = await prisma.supplier.findUnique({
    where: { id },
    include: { purchases: { select: { balance: true } } },
  });
  if (!supplier) return 0;
  const outstanding = supplier.purchases.reduce((sum, purchase) => sum + Number(purchase.balance), 0);
  return Number(supplier.openingBalance) + outstanding;
}
