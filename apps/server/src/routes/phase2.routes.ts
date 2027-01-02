/**
 * Phase 2 routes: payments, stock adjustments, returns, ledgers and reports.
 */
import { Router } from 'express';
import {
  allocatePaymentSchema,
  cancelSchema,
  createExpenseSchema,
  createPaymentSchema,
  createPurchaseReturnSchema,
  createSaleReturnSchema,
  createStockAdjustmentSchema,
  expenseListQuerySchema,
  ledgerQuerySchema,
  listOpenInvoicesSchema,
  listQuerySchema,
  reportQuerySchema,
} from '@wholesale/validation';
import { validate } from '../middleware/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import * as paymentsController from '../controllers/payments.controller.js';
import * as adjustmentsController from '../controllers/adjustments.controller.js';
import * as returnsController from '../controllers/returns.controller.js';
import * as ledgerController from '../controllers/ledger.controller.js';
import * as reportsController from '../controllers/reports.controller.js';
import * as expensesController from '../controllers/expenses.controller.js';

export const paymentsRouter = Router();

paymentsRouter.get(
  '/payments',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(paymentsController.listPayments),
);
paymentsRouter.get(
  '/payments/open-invoices',
  requireAuth,
  validate({ query: listOpenInvoicesSchema }),
  asyncHandler(paymentsController.listOpenInvoices),
);
paymentsRouter.get('/payments/:id', requireAuth, asyncHandler(paymentsController.getPayment));
paymentsRouter.post(
  '/payments',
  requireAuth,
  validate({ body: createPaymentSchema }),
  asyncHandler(paymentsController.createPayment),
);
paymentsRouter.post(
  '/payments/:id/allocate',
  requireAuth,
  validate({ body: allocatePaymentSchema }),
  asyncHandler(paymentsController.allocatePayment),
);
paymentsRouter.delete(
  '/payments/:id',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  asyncHandler(paymentsController.reversePayment),
);

export const adjustmentsRouter = Router();

adjustmentsRouter.get(
  '/adjustments',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(adjustmentsController.listAdjustments),
);
adjustmentsRouter.post(
  '/adjustments',
  requireAuth,
  requireRole('OWNER', 'MANAGER', 'STOCK_MANAGER'),
  validate({ body: createStockAdjustmentSchema }),
  asyncHandler(adjustmentsController.createAdjustment),
);

export const returnsRouter = Router();

returnsRouter.get(
  '/sale-returns',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(returnsController.listSaleReturns),
);
returnsRouter.post(
  '/sale-returns',
  requireAuth,
  validate({ body: createSaleReturnSchema }),
  asyncHandler(returnsController.createSaleReturn),
);
returnsRouter.get(
  '/purchase-returns',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(returnsController.listPurchaseReturns),
);
returnsRouter.post(
  '/purchase-returns',
  requireAuth,
  validate({ body: createPurchaseReturnSchema }),
  asyncHandler(returnsController.createPurchaseReturn),
);

export const ledgerRouter = Router();

ledgerRouter.get(
  '/ledger/customer',
  requireAuth,
  validate({ query: ledgerQuerySchema }),
  asyncHandler(ledgerController.getCustomerLedger),
);
ledgerRouter.get(
  '/ledger/supplier',
  requireAuth,
  validate({ query: ledgerQuerySchema }),
  asyncHandler(ledgerController.getSupplierLedger),
);

export const reportsRouter = Router();

reportsRouter.get(
  '/reports',
  requireAuth,
  validate({ query: reportQuerySchema }),
  asyncHandler(reportsController.getReport),
);

export const expensesRouter = Router();

expensesRouter.get(
  '/expenses',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  validate({ query: expenseListQuerySchema }),
  asyncHandler(expensesController.listExpenses),
);
expensesRouter.post(
  '/expenses',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  validate({ body: createExpenseSchema }),
  asyncHandler(expensesController.createExpense),
);
expensesRouter.post(
  '/expenses/:id/cancel',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  validate({ body: cancelSchema }),
  asyncHandler(expensesController.cancelExpense),
);
