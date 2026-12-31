import { Router } from 'express';
import { loginSchema, changePasswordSchema, createUserSchema } from '@wholesale/validation';
import { validate } from '../middleware/validate.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import * as authController from '../controllers/auth.controller.js';

export const authRouter = Router();

authRouter.post('/login', validate({ body: loginSchema }), asyncHandler(authController.login));
authRouter.post('/logout', requireAuth, asyncHandler(authController.logout));
authRouter.get('/me', requireAuth, asyncHandler(authController.me));
authRouter.post(
  '/change-password',
  requireAuth,
  validate({ body: changePasswordSchema }),
  asyncHandler(authController.changePassword),
);
authRouter.get('/users', requireAuth, requireRole('OWNER', 'MANAGER'), asyncHandler(authController.listUsers));
authRouter.post(
  '/users',
  requireAuth,
  requireRole('OWNER'),
  validate({ body: createUserSchema }),
  asyncHandler(authController.createUser),
);
