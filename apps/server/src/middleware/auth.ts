/**
 * Authentication middleware.
 *
 * The bearer token may arrive either in the `Authorization` header or in an
 * httpOnly cookie (used by the PWA so that a page reload keeps the session).
 */
import type { NextFunction, Request, Response } from 'express';
import { AUTH_COOKIE_NAME } from '@wholesale/constants';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { verifyToken } from '../lib/jwt.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        email: string;
        role: string;
        sessionId: string;
      };
    }
  }
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7).trim();
  const cookieToken = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIE_NAME];
  if (cookieToken) return cookieToken;
  return null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) throw AppError.unauthorized();

    const payload = verifyToken(token);

    const session = await prisma.session.findUnique({
      where: { tokenId: payload.sid },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw AppError.unauthorized('Session expired, please sign in again');
    }

    if (!session.user.isActive) {
      throw AppError.forbidden('This account has been deactivated');
    }

    req.auth = {
      userId: session.user.id,
      email: session.user.email,
      role: session.user.role,
      sessionId: session.id,
    };

    next();
  } catch (error) {
    next(error);
  }
}

/** Attaches the user when a valid token exists, but never rejects the request. */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractToken(req);
  if (!token) return next();
  try {
    await requireAuth(req, _res, next);
  } catch {
    next();
  }
}

/** Restricts a route to the given roles. */
export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) return next(AppError.unauthorized());
    if (!roles.includes(req.auth.role)) return next(AppError.forbidden());
    next();
  };
}
