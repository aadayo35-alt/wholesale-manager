import { Router } from 'express';
import { shopProfileSchema } from '@wholesale/validation';
import { validate } from '../middleware/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import * as shopController from '../controllers/shop.controller.js';

export const shopRouter = Router();

shopRouter.get('/shop', asyncHandler(shopController.getShop));
shopRouter.get('/config', asyncHandler(shopController.getPublicConfig));
shopRouter.put(
  '/shop',
  requireAuth,
  requireRole('OWNER', 'MANAGER'),
  validate({ body: shopProfileSchema }),
  asyncHandler(shopController.updateShop),
);
