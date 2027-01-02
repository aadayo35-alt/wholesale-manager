/**
 * API router - all application endpoints are mounted under /api/v1.
 */
import { Router } from 'express';
import { healthRouter } from './health.routes.js';
import { authRouter } from './auth.routes.js';
import { shopRouter } from './shop.routes.js';
import { dashboardRouter } from './dashboard.routes.js';
import {
  catalogueRouter,
  inventoryRouter,
  partiesRouter,
  salesRouter,
  purchasesRouter,
} from './catalogue.routes.js';
import {
  adjustmentsRouter,
  expensesRouter,
  ledgerRouter,
  paymentsRouter,
  reportsRouter,
  returnsRouter,
} from './phase2.routes.js';

export const apiRouter = Router();

apiRouter.use('/', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/', shopRouter);
apiRouter.use('/', dashboardRouter);
apiRouter.use('/', catalogueRouter);
apiRouter.use('/', inventoryRouter);
apiRouter.use('/', partiesRouter);
apiRouter.use('/', salesRouter);
apiRouter.use('/', purchasesRouter);
apiRouter.use('/', paymentsRouter);
apiRouter.use('/', adjustmentsRouter);
apiRouter.use('/', returnsRouter);
apiRouter.use('/', ledgerRouter);
apiRouter.use('/', reportsRouter);
apiRouter.use('/', expensesRouter);
