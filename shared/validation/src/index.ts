/**
 * Shared Zod validation schemas.
 *
 * The same schemas validate data on the Express API boundary and, when useful,
 * on the client before a request is sent.
 */

import { z } from 'zod';
import { BUSINESS_CATEGORIES, MIN_PASSWORD_LENGTH, ROLES, UNITS } from '@wholesale/constants';

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required')
  .email('Enter a valid email address')
  .toLowerCase();

export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(128, 'Password is too long');

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9+\-\s()]{7,20}$/, 'Enter a valid phone number');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordSchema,
});

export const roleSchema = z.enum(
  ROLES as unknown as [string, ...string[]]
).transform((value) => value as (typeof ROLES)[keyof typeof ROLES]);

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(120),
  email: emailSchema,
  phone: phoneSchema.optional().nullable(),
  password: passwordSchema,
  role: roleSchema,
  isActive: z.boolean().optional().default(true),
});

export const unitSchema = z.enum(UNITS as unknown as [string, ...string[]]);

export const productSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(2, 'SKU is required')
    .max(40)
    .regex(/^[A-Za-z0-9._-]+$/, 'SKU may only contain letters, numbers, dots, dashes and underscores'),
  name: z.string().trim().min(2, 'Product name is required').max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  categoryId: z.string().cuid().optional().nullable(),
  unit: unitSchema,
  purchasePrice: z.coerce.number().min(0, 'Purchase price cannot be negative').max(1_000_000_000),
  salePrice: z.coerce.number().min(0, 'Sale price cannot be negative').max(1_000_000_000),
  taxRate: z.coerce.number().min(0).max(100).optional().default(0),
  stockQuantity: z.coerce.number().int().min(0).optional().default(0),
  reorderLevel: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required').max(160),
  phone: phoneSchema.optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  openingBalance: z.coerce.number().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required').max(160),
  phone: phoneSchema.optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  openingBalance: z.coerce.number().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const saleItemSchema = z.object({
  productId: z.string().cuid('Invalid product'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1_000_000),
  unitPrice: z.coerce.number().min(0).max(1_000_000_000),
  discount: z.coerce.number().min(0).optional().default(0),
});

export const createSaleSchema = z.object({
  customerId: z.string().cuid().optional().nullable(),
  discount: z.coerce.number().min(0).optional().default(0),
  paidAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(saleItemSchema).min(1, 'Add at least one product to the sale'),
});

export const purchaseItemSchema = z.object({
  productId: z.string().cuid('Invalid product'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1_000_000),
  unitCost: z.coerce.number().min(0).max(1_000_000_000),
});

export const createPurchaseSchema = z.object({
  supplierId: z.string().cuid().optional().nullable(),
  paidAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(purchaseItemSchema).min(1, 'Add at least one product to the purchase'),
});

export const shopProfileSchema = z.object({
  name: z.string().trim().min(2).max(160),
  legalName: z.string().trim().max(160).optional().nullable(),
  ownerName: z.string().trim().min(2).max(120),
  phone: phoneSchema,
  secondaryPhone: phoneSchema.optional().nullable(),
  email: emailSchema.optional().nullable(),
  address: z.string().trim().min(2).max(400),
  city: z.string().trim().min(2).max(80),
  province: z.string().trim().max(80).optional().nullable(),
  country: z.string().trim().min(2).max(80),
  currency: z.string().trim().length(3),
  categories: z.array(z.enum(BUSINESS_CATEGORIES as unknown as [string, ...string[]])).default([]),
  taxIdentifier: z.string().trim().max(60).optional().nullable(),
  invoicePrefix: z.string().trim().min(1).max(10),
  fiscalYearStartMonth: z.coerce.number().int().min(1).max(12),
});

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(200).optional().default(25),
  search: z.string().trim().max(120).optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type CustomerInput = z.infer<typeof customerSchema>;
export type SupplierInput = z.infer<typeof supplierSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type ShopProfileInput = z.infer<typeof shopProfileSchema>;
export type ListQuery = z.infer<typeof listQuerySchema>;
