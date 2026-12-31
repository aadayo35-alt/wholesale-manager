/**
 * JWT issuing/verification helpers.
 */
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

export interface TokenPayload {
  sub: string;
  email: string;
  role: string;
  sid: string;
}

export interface IssuedToken {
  token: string;
  expiresAt: Date;
}

export function issueToken(payload: TokenPayload): IssuedToken {
  const expiresInSeconds = env.SESSION_TTL_HOURS * 60 * 60;
  const token = jwt.sign(payload, env.JWT_SECRET, { expiresIn: expiresInSeconds });
  return {
    token,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000),
  };
}

export function verifyToken(token: string): TokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === 'string') throw new Error('Unexpected token payload');
    return decoded as unknown as TokenPayload;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw AppError.unauthorized('Session expired or invalid');
  }
}
