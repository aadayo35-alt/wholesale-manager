/**
 * Authentication controller.
 */
import type { Request, Response } from 'express';
import { AUTH_COOKIE_NAME } from '@wholesale/constants';
import { AppError } from '../lib/errors.js';
import * as authService from '../services/auth.service.js';
import { getShopProfile } from '../services/shop.service.js';

function clientIp(req: Request): string | undefined {
  return req.ip ?? req.socket.remoteAddress ?? undefined;
}

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = req.body as { email: string; password: string };

  const result = await authService.login(email, password, {
    userAgent: req.headers['user-agent'],
    ipAddress: clientIp(req),
  });

  // httpOnly cookie keeps the PWA session across reloads and restarts.
  res.cookie(AUTH_COOKIE_NAME, result.token, authService.sessionCookieOptions());

  res.json({ data: result });
}

export async function logout(req: Request, res: Response): Promise<void> {
  if (req.auth) {
    await authService.logout(req.auth.sessionId);
  }
  res.clearCookie(AUTH_COOKIE_NAME, authService.clearSessionCookieOptions());
  res.json({ data: { success: true } });
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.auth) throw AppError.unauthorized();

  const user = await authService.listUsers();
  const current = user.find((candidate) => candidate.id === req.auth?.userId);
  if (!current) throw AppError.notFound('User not found');

  const shop = await getShopProfile();
  res.json({ data: { user: current, shop } });
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  if (!req.auth) throw AppError.unauthorized();
  const { currentPassword, newPassword } = req.body as {
    currentPassword: string;
    newPassword: string;
  };
  await authService.changePassword(req.auth.userId, currentPassword, newPassword);
  res.clearCookie(AUTH_COOKIE_NAME, authService.clearSessionCookieOptions());
  res.json({ data: { success: true } });
}

export async function listUsers(_req: Request, res: Response): Promise<void> {
  const users = await authService.listUsers();
  res.json({ data: users });
}

export async function createUser(req: Request, res: Response): Promise<void> {
  const input = req.body as {
    name: string;
    email: string;
    phone?: string | null;
    password: string;
    role: string;
    isActive: boolean;
  };
  const user = await authService.createUser(input);
  res.status(201).json({ data: user });
}
