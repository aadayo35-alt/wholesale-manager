import { Router } from 'express';
import { asyncHandler } from '../lib/asyncHandler.js';
import { getHealth } from '../controllers/health.controller.js';

export const healthRouter = Router();

healthRouter.get('/health', asyncHandler(getHealth));
healthRouter.get('/healthz', asyncHandler(getHealth));
