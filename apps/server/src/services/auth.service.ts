/**
 * Authentication service: credentials verification, session lifecycle.
 */
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { issueToken } from '../lib/jwt.js';
import { env } from '../config/env.js';
import type { AuthUser, LoginResponse } from '@wholesale/types';
import { getShopProfile } from './shop.service.js';

function toAuthUser(user: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}): AuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role as AuthUser['role'],
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function login(email: string, password: string, meta: { userAgent?: string; ipAddress?: string }): Promise<LoginResponse> {
  const user = await prisma.user.findUnique({ where: { email } });

  // Always perform a hash comparison so that timing does not reveal whether the
  // account exists.
  const hash = user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
  const passwordMatches = await verifyPassword(password, hash);

  if (!user || !passwordMatches) {
    throw AppError.unauthorized('Incorrect email or password');
  }

  if (!user.isActive) {
    throw AppError.forbidden('This account has been deactivated');
  }

  const sessionId = crypto.randomUUID();
  const { token, expiresAt } = issueToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    sid: sessionId,
  });

  await prisma.session.create({
    data: {
      id: sessionId,
      tokenId: sessionId,
      userId: user.id,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
      expiresAt,
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const shop = await getShopProfile();

  return {
    user: toAuthUser({ ...user, lastLoginAt: new Date() }),
    token,
    expiresAt: expiresAt.toISOString(),
    shop,
  };
}

export async function logout(sessionId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw AppError.notFound('User not found');

  const matches = await verifyPassword(currentPassword, user.passwordHash);
  if (!matches) throw AppError.badRequest('Current password is incorrect');

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(newPassword) },
  });

  // Invalidate every other session of this user.
  await prisma.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function listUsers(): Promise<AuthUser[]> {
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
  return users.map(toAuthUser);
}

export async function createUser(input: {
  name: string;
  email: string;
  phone?: string | null;
  password: string;
  role: string;
  isActive: boolean;
}): Promise<AuthUser> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw AppError.conflict('A user with this email already exists');

  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      phone: input.phone ?? null,
      passwordHash: await hashPassword(input.password),
      role: input.role,
      isActive: input.isActive,
    },
  });

  return toAuthUser(user);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.COOKIE_SECURE,
    maxAge: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
    path: '/',
  };
}

/**
 * Options used when clearing the session cookie.
 *
 * A browser only removes a cookie when the clearing attributes match the ones
 * used when it was set, so the same flags are repeated here (without `maxAge`).
 */
export function clearSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.COOKIE_SECURE,
    path: '/',
  };
}
