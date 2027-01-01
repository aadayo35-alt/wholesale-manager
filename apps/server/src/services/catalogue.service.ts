/**
 * Catalogue service: categories and products.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import type { Category, Product } from '@wholesale/types';

function toProduct(product: {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  unit: string;
  packSize: number;
  packUnit: string | null;
  purchasePrice: unknown;
  salePrice: unknown;
  avgCost: unknown;
  taxRate: unknown;
  stockQuantity: number;
  reorderLevel: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  category?: { name: string } | null;
}): Product {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    description: product.description,
    categoryId: product.categoryId,
    categoryName: product.category?.name ?? null,
    unit: product.unit as Product['unit'],
    packSize: product.packSize,
    packUnit: product.packUnit,
    purchasePrice: Number(product.purchasePrice),
    salePrice: Number(product.salePrice),
    avgCost: Number(product.avgCost),
    taxRate: Number(product.taxRate),
    stockQuantity: product.stockQuantity,
    reorderLevel: product.reorderLevel,
    isActive: product.isActive,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

export async function listCategories(): Promise<Category[]> {
  const categories = await prisma.category.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { products: true } } },
  });

  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    description: category.description,
    parentId: category.parentId,
    isActive: category.isActive,
    productCount: category._count.products,
  }));
}

export async function listProducts(options: {
  page: number;
  pageSize: number;
  search?: string;
  isActive?: boolean;
  categoryId?: string;
}) {
  const where = {
    ...(options.isActive === undefined ? {} : { isActive: options.isActive }),
    ...(options.categoryId ? { categoryId: options.categoryId } : {}),
    ...(options.search
      ? {
          OR: [
            { name: { contains: options.search, mode: 'insensitive' as const } },
            { sku: { contains: options.search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      include: { category: { select: { name: true } } },
      orderBy: { name: 'asc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
  ]);

  return {
    items: products.map(toProduct),
    page: options.page,
    pageSize: options.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
  };
}

export async function getProduct(id: string): Promise<Product> {
  const product = await prisma.product.findUnique({
    where: { id },
    include: { category: { select: { name: true } } },
  });
  if (!product) throw AppError.notFound('Product not found');
  return toProduct(product);
}

/**
 * A pack only makes sense when it holds more than one piece and has a name,
 * otherwise the shopkeeper cannot tell what a carton means.
 */
function assertPackIsUsable(packSize: number, packUnit: string | null | undefined): void {
  if (packSize > 1 && !packUnit) {
    throw AppError.badRequest('Name the pack (for example CARTON or DOZEN)');
  }
}

export async function createProduct(input: {
  sku: string;
  name: string;
  description?: string | null;
  categoryId?: string | null;
  unit: string;
  packSize: number;
  packUnit?: string | null;
  purchasePrice: number;
  salePrice: number;
  taxRate: number;
  stockQuantity: number;
  reorderLevel: number;
  isActive: boolean;
}): Promise<Product> {
  const existing = await prisma.product.findUnique({ where: { sku: input.sku } });
  if (existing) throw AppError.conflict(`Product with SKU ${input.sku} already exists`);

  assertPackIsUsable(input.packSize, input.packUnit);

  const product = await prisma.product.create({
    data: {
      sku: input.sku,
      name: input.name,
      description: input.description ?? null,
      categoryId: input.categoryId ?? null,
      unit: input.unit,
      packSize: input.packSize,
      packUnit: input.packUnit ?? null,
      purchasePrice: input.purchasePrice,
      salePrice: input.salePrice,
      // The opening stock sets the cost of the goods that are in the stock.
      avgCost: input.purchasePrice,
      taxRate: input.taxRate,
      stockQuantity: input.stockQuantity,
      reorderLevel: input.reorderLevel,
      isActive: input.isActive,
    },
    include: { category: { select: { name: true } } },
  });

  if (input.stockQuantity > 0) {
    await prisma.stockMovement.create({
      data: {
        productId: product.id,
        type: 'OPENING',
        quantity: input.stockQuantity,
        balanceAfter: input.stockQuantity,
        reference: 'Opening stock',
      },
    });
  }

  return toProduct(product);
}

export async function updateProduct(
  id: string,
  input: Partial<{
    sku: string;
    name: string;
    description: string | null;
    categoryId: string | null;
    unit: string;
    packSize: number;
    packUnit?: string | null;
    purchasePrice: number;
    salePrice: number;
    taxRate: number;
    reorderLevel: number;
    isActive: boolean;
    /** Accepted for API compatibility but never applied - see below. */
    stockQuantity: number;
  }>,
): Promise<Product> {
  const current = await prisma.product.findUnique({ where: { id } });
  if (!current) throw AppError.notFound('Product not found');

  assertPackIsUsable(input.packSize ?? current.packSize, input.packUnit ?? current.packUnit);

  // Stock is only changed through a sale, a purchase, a return or a stock
  // adjustment, because each of those writes a stock movement. Overwriting the
  // quantity here would leave the stock history incomplete, so the value that
  // the form sends is deliberately dropped.
  const { stockQuantity: _ignoredStock, ...data } = input;

  const product = await prisma.product.update({
    where: { id },
    data,
    include: { category: { select: { name: true } } },
  });

  return toProduct(product);
}

export async function deleteProduct(id: string): Promise<void> {
  const current = await prisma.product.findUnique({ where: { id } });
  if (!current) throw AppError.notFound('Product not found');
  await prisma.product.update({ where: { id }, data: { isActive: false } });
}
