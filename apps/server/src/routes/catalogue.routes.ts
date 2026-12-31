import { Router } from 'express';
import {
  listQuerySchema,
  productSchema,
  customerSchema,
  supplierSchema,
  createSaleSchema,
  createPurchaseSchema,
} from '@wholesale/validation';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import * as catalogueController from '../controllers/catalogue.controller.js';
import * as partiesController from '../controllers/parties.controller.js';
import * as salesController from '../controllers/sales.controller.js';
import * as purchasesController from '../controllers/purchases.controller.js';

export const catalogueRouter = Router();

catalogueRouter.get('/categories', requireAuth, asyncHandler(catalogueController.listCategories));
catalogueRouter.get(
  '/products',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(catalogueController.listProducts),
);
catalogueRouter.get('/products/:id', requireAuth, asyncHandler(catalogueController.getProduct));
catalogueRouter.post(
  '/products',
  requireAuth,
  validate({ body: productSchema }),
  asyncHandler(catalogueController.createProduct),
);
catalogueRouter.put(
  '/products/:id',
  requireAuth,
  validate({ body: productSchema.partial() }),
  asyncHandler(catalogueController.updateProduct),
);
catalogueRouter.delete('/products/:id', requireAuth, asyncHandler(catalogueController.deleteProduct));

export const partiesRouter = Router();

partiesRouter.get('/customers', requireAuth, asyncHandler(partiesController.listCustomers));
partiesRouter.post(
  '/customers',
  requireAuth,
  validate({ body: customerSchema }),
  asyncHandler(partiesController.createCustomer),
);
partiesRouter.get('/suppliers', requireAuth, asyncHandler(partiesController.listSuppliers));
partiesRouter.post(
  '/suppliers',
  requireAuth,
  validate({ body: supplierSchema }),
  asyncHandler(partiesController.createSupplier),
);

export const salesRouter = Router();

salesRouter.get(
  '/sales',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(salesController.listSales),
);
salesRouter.get('/sales/:id', requireAuth, asyncHandler(salesController.getSale));
salesRouter.post(
  '/sales',
  requireAuth,
  validate({ body: createSaleSchema }),
  asyncHandler(salesController.createSale),
);

export const purchasesRouter = Router();

purchasesRouter.get(
  '/purchases',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(purchasesController.listPurchases),
);
purchasesRouter.get('/purchases/:id', requireAuth, asyncHandler(purchasesController.getPurchase));
purchasesRouter.post(
  '/purchases',
  requireAuth,
  validate({ body: createPurchaseSchema }),
  asyncHandler(purchasesController.createPurchase),
);
