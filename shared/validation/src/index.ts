/**
 * Shared Zod validation schemas.
 *
 * The same schemas validate data on the Express API boundary and, when useful,
 * on the client before a request is sent.
 */

import { z } from 'zod';
import {
  ALLOCATION_TARGET_TYPES,
  BUSINESS_CATEGORIES,
  EXPENSE_KINDS,
  EXPENSE_PAYMENT_METHODS,
  LEDGER_ENTRY_TYPES,
  MIN_PASSWORD_LENGTH,
  PAYMENT_DIRECTIONS,
  PAYMENT_METHODS,
  ROLES,
  STOCK_ADJUSTMENT_REASONS,
  STOCK_ADJUSTMENT_TYPES,
  UNITS,
} from '@wholesale/constants';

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
  /// How many pieces one pack holds. One means the product has no packs.
  packSize: z.coerce.number().int('Pack size must be a whole number').min(1).max(100_000).optional().default(1),
  /// The name of the pack ("CARTON", "DOZEN", ...). Only needed when the
  /// pack size is bigger than one.
  packUnit: z.string().trim().max(20).optional().nullable(),
  purchasePrice: z.coerce.number().min(0, 'Purchase price cannot be negative').max(1_000_000_000),
  salePrice: z.coerce.number().min(0, 'Sale price cannot be negative').max(1_000_000_000),
  taxRate: z.coerce.number().min(0).max(100).optional().default(0),
  stockQuantity: z.coerce.number().int().min(0).optional().default(0),
  reorderLevel: z.coerce.number().int().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

/**
 * A customer is created with an opening balance.
 *
 * The closing balance of the khata (`balance`) is not part of this schema: it
 * is worked out by the invoices and the payments of the customer.
 */
export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required').max(160),
  phone: phoneSchema.optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  openingBalance: z.coerce.number().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

/**
 * A supplier is created with an opening balance.
 *
 * The closing balance of the khata (`balance`) is not part of this schema: it
 * is worked out by the bills and the payments of the supplier.
 */
export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required').max(160),
  phone: phoneSchema.optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  openingBalance: z.coerce.number().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

/**
 * Partial update of a customer. `openingBalance` is deliberately not
 * editable here: it is an accounting entry, corrected through the ledger.
 */
export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required').max(160).optional(),
  phone: phoneSchema.optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const updateSupplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name is required').max(160).optional(),
  phone: phoneSchema.optional().nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  isActive: z.boolean().optional(),
});

/// How the money of a payment was received or paid.
export const paymentMethodSchema = z.enum(
  PAYMENT_METHODS as unknown as [string, ...string[]]
).transform((value) => value as (typeof PAYMENT_METHODS)[number]);

export const saleItemSchema = z.object({
  productId: z.string().cuid('Invalid product'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1_000_000),
  /// The unit the quantity was entered in ("PIECE", "CARTON", ...).
  unitLabel: z.string().trim().max(20).optional().default('PIECE'),
  unitPrice: z.coerce.number().min(0).max(1_000_000_000),
  discount: z.coerce.number().min(0).optional().default(0),
});

export const createSaleSchema = z.object({
  customerId: z.string().cuid().optional().nullable(),
  discount: z.coerce.number().min(0).optional().default(0),
  paidAmount: z.coerce.number().min(0).optional().default(0),
  /// How the money was received at the counter. It decides which account of
  /// the shop the money is put on.
  paymentMethod: paymentMethodSchema.optional().default('CASH'),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(saleItemSchema).min(1, 'Add at least one product to the sale'),
});

export const purchaseItemSchema = z.object({
  productId: z.string().cuid('Invalid product'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1_000_000),
  /// The unit the quantity was entered in ("PIECE", "CARTON", ...).
  unitLabel: z.string().trim().max(20).optional().default('PIECE'),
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

/// The reason a sale or a purchase is cancelled.
export const cancelSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(200).optional().default(25),
  search: z.string().trim().max(120).optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  /** Only used by the product list, to narrow the products down to a category. */
  categoryId: z.string().trim().max(60).optional(),
  /** Only used by the inventory list, to show the low stock products only. */
  lowStockOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

/* -------------------------------------------------------------------------- */
/* Phase 2 - payments, adjustments, returns, reports                          */
/* -------------------------------------------------------------------------- */

export const paymentDirectionSchema = z.enum(
  PAYMENT_DIRECTIONS as unknown as [string, ...string[]]
).transform((value) => value as (typeof PAYMENT_DIRECTIONS)[number]);

/**
 * One part of a payment that settles one invoice.
 *
 * A payment can spread over several invoices, so the shopkeeper can write
 * "500 rupees against three invoices" in one go.
 */
export const paymentAllocationInputSchema = z
  .object({
    /// The invoice this part of the money settles. Exactly one of the two is
    /// given: a sale for money received, a purchase for money paid.
    saleId: z.string().cuid().optional().nullable(),
    purchaseId: z.string().cuid().optional().nullable(),
    amount: z.coerce.number().positive('Amount must be greater than zero').max(1_000_000_000),
  })
  .superRefine((value, ctx) => {
    if (value.saleId && value.purchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['purchaseId'],
        message: 'A part of a payment settles either an invoice or a purchase',
      });
    }
    if (!value.saleId && !value.purchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['saleId'],
        message: 'Select the invoice this part of the money settles',
      });
    }
  });

export const createPaymentSchema = z
  .object({
    direction: paymentDirectionSchema,
    amount: z.coerce.number().positive('Amount must be greater than zero').max(1_000_000_000),
    method: paymentMethodSchema.optional().default('CASH'),
    saleId: z.string().cuid().optional().nullable(),
    purchaseId: z.string().cuid().optional().nullable(),
    customerId: z.string().cuid().optional().nullable(),
    supplierId: z.string().cuid().optional().nullable(),
    /// How the money is spread over the invoices. Without it the payment is
    /// only an advance on the account.
    allocations: z.array(paymentAllocationInputSchema).optional(),
    reference: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(1000).optional().nullable(),
    paidAt: z.coerce.date().optional(),
  })
  .superRefine((value, ctx) => {
    // A payment must point at a party and at the matching invoice, otherwise
    // the ledger entry cannot be attributed to anyone.
    if (value.direction === 'RECEIVE' && !value.customerId && !value.saleId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customerId'],
        message: 'Select the customer this payment was received from',
      });
    }
    if (value.direction === 'PAY' && !value.supplierId && !value.purchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['supplierId'],
        message: 'Select the supplier this payment was made to',
      });
    }
    if (value.direction === 'RECEIVE' && value.purchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['purchaseId'],
        message: 'A customer receipt cannot be linked to a purchase',
      });
    }
    if (value.direction === 'PAY' && value.saleId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['saleId'],
        message: 'A supplier payment cannot be linked to a sale',
      });
    }

    // The parts of the payment may never be more than the payment itself.
    if (value.allocations && value.allocations.length > 0) {
      const allocated = value.allocations.reduce((sum, entry) => sum + entry.amount, 0);
      if (allocated > value.amount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allocations'],
          message: 'The allocated amounts are more than the payment',
        });
      }

      // Every part has to point in the same direction as the payment.
      for (const [index, entry] of value.allocations.entries()) {
        if (value.direction === 'RECEIVE' && entry.purchaseId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['allocations', index, 'purchaseId'],
            message: 'A customer receipt cannot settle a purchase',
          });
        }
        if (value.direction === 'PAY' && entry.saleId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['allocations', index, 'saleId'],
            message: 'A supplier payment cannot settle an invoice',
          });
        }
      }
    }
  });

/**
 * Spreads the advance of a payment over the invoices it settles.
 *
 * This is used when the money was received earlier and the invoices are made
 * later.
 */
export const allocatePaymentSchema = z
  .object({
    allocations: z.array(paymentAllocationInputSchema).min(1, 'Add at least one invoice'),
  })
  .superRefine((value, ctx) => {
    const allocated = value.allocations.reduce((sum, entry) => sum + entry.amount, 0);
    if (allocated <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allocations'],
        message: 'The allocated amounts must be greater than zero',
      });
    }
  });

export const stockAdjustmentTypeSchema = z.enum(
  STOCK_ADJUSTMENT_TYPES as unknown as [string, ...string[]]
).transform((value) => value as (typeof STOCK_ADJUSTMENT_TYPES)[number]);

export const stockAdjustmentReasonSchema = z.enum(
  STOCK_ADJUSTMENT_REASONS as unknown as [string, ...string[]]
).transform((value) => value as (typeof STOCK_ADJUSTMENT_REASONS)[number]);

export const expenseKindSchema = z
  .enum(EXPENSE_KINDS as unknown as [string, ...string[]])
  .transform((value) => value as (typeof EXPENSE_KINDS)[number]);

export const expensePaymentMethodSchema = z
  .enum(EXPENSE_PAYMENT_METHODS as unknown as [string, ...string[]])
  .transform((value) => value as (typeof EXPENSE_PAYMENT_METHODS)[number]);

export const createExpenseSchema = z.object({
  /// EXPENSE, SALARY or RENT.
  kind: expenseKindSchema,
  /// What the money was spent on, for example "Electricity".
  category: z.string().trim().min(1, 'Enter a category').max(120),
  /// The money that was spent. It is always more than zero.
  amount: z.coerce.number().positive('Amount must be greater than zero').max(1_000_000_000),
  /// The day the money was spent.
  expenseDate: z.coerce.date(),
  note: z.string().trim().max(1000).optional().nullable(),
  /// The way the money was paid.
  paymentMethod: expensePaymentMethodSchema,
});

export const expenseListQuerySchema = listQuerySchema.extend({
  /// Only the expenses of this kind are shown.
  kind: expenseKindSchema.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const createStockAdjustmentSchema = z
  .object({
    productId: z.string().cuid('Select a product'),
    type: stockAdjustmentTypeSchema,
    quantity: z.coerce.number().int('Quantity must be a whole number').min(0),
    reason: stockAdjustmentReasonSchema,
    /// The cost of one piece, only asked for when stock is added. It moves the
    /// average cost of the product.
    unitCost: z.coerce.number().min(0).max(1_000_000_000).optional(),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.type !== 'SET' && value.quantity <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quantity'],
        message: 'Quantity must be greater than zero',
      });
    }
  });

export const saleReturnItemSchema = z.object({
  productId: z.string().cuid('Invalid product'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1_000_000),
  /// The unit the quantity was entered in ("PIECE", "CARTON", ...).
  unitLabel: z.string().trim().max(20).optional().default('PIECE'),
  unitPrice: z.coerce.number().min(0).max(1_000_000_000),
});

export const createSaleReturnSchema = z.object({
  // A return always belongs to an invoice, so the invoice and the customer
  // that is credited are always in agreement.
  saleId: z.string().cuid('Select the invoice the goods are returned against'),
  customerId: z.string().cuid().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(saleReturnItemSchema).min(1, 'Add at least one product to the return'),
});

export const purchaseReturnItemSchema = z.object({
  productId: z.string().cuid('Invalid product'),
  quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1_000_000),
  /// The unit the quantity was entered in ("PIECE", "CARTON", ...).
  unitLabel: z.string().trim().max(20).optional().default('PIECE'),
  unitCost: z.coerce.number().min(0).max(1_000_000_000),
});

export const createPurchaseReturnSchema = z.object({
  // A return always belongs to a purchase bill.
  purchaseId: z.string().cuid('Select the purchase the goods are returned against'),
  supplierId: z.string().cuid().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(purchaseReturnItemSchema).min(1, 'Add at least one product to the return'),
});

export const ledgerQuerySchema = z.object({
  partyId: z.string().cuid('Select a customer or supplier'),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /// Only the entries of this kind are shown, for example only the payments.
  entryType: z.enum(LEDGER_ENTRY_TYPES as unknown as [string, ...string[]]).optional(),
});

export const reportQuerySchema = z.object({
  type: z.enum(['SALES', 'PURCHASES', 'INVENTORY', 'CUSTOMER_LEDGER', 'SUPPLIER_LEDGER']),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  partyId: z.string().cuid().optional(),
  format: z.enum(['json', 'xlsx', 'pdf']).optional().default('json'),
});

/**
 * The invoices a payment can be spread over.
 *
 * The shopkeeper sees the invoices that are still open and writes how much of
 * the money goes to each of them.
 */
export const listOpenInvoicesSchema = z.object({
  customerId: z.string().cuid().optional(),
  supplierId: z.string().cuid().optional(),
  direction: paymentDirectionSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type CustomerInput = z.infer<typeof customerSchema>;
export type SupplierInput = z.infer<typeof supplierSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type ShopProfileInput = z.infer<typeof shopProfileSchema>;
export type ListQuery = z.infer<typeof listQuerySchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type PaymentAllocationInput = z.infer<typeof paymentAllocationInputSchema>;
export type AllocatePaymentInput = z.infer<typeof allocatePaymentSchema>;
export type ListOpenInvoicesInput = z.infer<typeof listOpenInvoicesSchema>;
export type CreateStockAdjustmentInput = z.infer<typeof createStockAdjustmentSchema>;
export type CreateSaleReturnInput = z.infer<typeof createSaleReturnSchema>;
export type CreatePurchaseReturnInput = z.infer<typeof createPurchaseReturnSchema>;
export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export type CancelInput = z.infer<typeof cancelSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type ExpenseListQuery = z.infer<typeof expenseListQuerySchema>;
