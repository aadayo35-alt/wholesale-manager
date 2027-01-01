import { Router } from 'express';
import {
  listQuerySchema,
  productSchema,
  customerSchema,
  supplierSchema,
  createSaleSchema,
  createPurchaseSchema,
  cancelSchema,
  updateCustomerSchema,
  updateSupplierSchema,
} from '@wholesale/validation';
import { validate } from '../middleware/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import * as catalogueController from '../controllers/catalogue.controller.js';
import * as inventoryController from '../controllers/inventory.controller.js';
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

/**
 * The stock of the shop.
 *
 * The list shows the value of the stock at the purchase price, the summary
 * shows the totals of every product - not only of the page on the screen.
 */
export const inventoryRouter = Router();

inventoryRouter.get(
  '/inventory',
  requireAuth,
  validate({ query: listQuerySchema }),
  asyncHandler(inventoryController.listInventory),
);
inventoryRouter.get(
  '/inventory/summary',
  requireAuth,
  asyncHandler(inventoryController.getInventorySummary),
);

export const partiesRouter = Router();

partiesRouter.get('/customers', requireAuth, asyncHandler(partiesController.listCustomers));
partiesRouter.post(
  '/customers',
  requireAuth,
  validate({ body: customerSchema }),
  asyncHandler(partiesController.createCustomer),
);
partiesRouter.put(
  '/customers/:id',
  requireAuth,
  validate({ body: updateCustomerSchema }),
  asyncHandler(partiesController.updateCustomer),
);
partiesRouter.delete(
  '/customers/:id',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  asyncHandler(partiesController.deleteCustomer),
);
partiesRouter.get('/suppliers', requireAuth, asyncHandler(partiesController.listSuppliers));
partiesRouter.post(
  '/suppliers',
  requireAuth,
  validate({ body: supplierSchema }),
  asyncHandler(partiesController.createSupplier),
);
partiesRouter.put(
  '/suppliers/:id',
  requireAuth,
  validate({ body: updateSupplierSchema }),
  asyncHandler(partiesController.updateSupplier),
);
partiesRouter.delete(
  '/suppliers/:id',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  asyncHandler(partiesController.deleteSupplier),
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
// Only the manager and the owner may cancel an invoice - the stock and the
// money of the shop are moved back with it.
salesRouter.post(
  '/sales/:id/cancel',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  validate({ body: cancelSchema }),
  asyncHandler(salesController.cancelSale),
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
purchasesRouter.post(
  '/purchases/:id/cancel',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  validate({ body: cancelSchema }),
  asyncHandler(purchasesController.cancelPurchase),
);
