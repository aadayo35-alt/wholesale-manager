/**
 * API router - all application endpoints are mounted under /api/v1.
 */
import { Router } from 'express';
import { healthRouter } from './health.routes.js';
import { authRouter } from './auth.routes.js';
import { shopRouter } from './shop.routes.js';
import { dashboardRouter } from './dashboard.routes.js';
import { catalogueRouter, partiesRouter, salesRouter, purchasesRouter } from './catalogue.routes.js';

export const apiRouter = Router();

apiRouter.use('/', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/', shopRouter);
apiRouter.use('/', dashboardRouter);
apiRouter.use('/', catalogueRouter);
apiRouter.use('/', partiesRouter);
apiRouter.use('/', salesRouter);
apiRouter.use('/', purchasesRouter);
