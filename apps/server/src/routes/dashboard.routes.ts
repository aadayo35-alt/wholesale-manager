import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import * as dashboardController from '../controllers/dashboard.controller.js';

export const dashboardRouter = Router();

dashboardRouter.get('/dashboard/summary', requireAuth, asyncHandler(dashboardController.summary));
