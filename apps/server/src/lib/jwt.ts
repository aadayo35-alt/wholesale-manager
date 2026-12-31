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

/**
 * A short lived token that authorises a single file download.
 *
 * The download itself is started by a plain link, which cannot carry the
 * `Authorization` header. Such a link is still sent with the session cookie,
 * but a download that is relayed by an intermediate host (a preview tunnel,
 * for example) loses the cookie. The download token proves that the request
 * was started by a signed in user, and it expires after a few minutes.
 */
export interface DownloadTokenPayload {
  sub: string;
  purpose: 'download';
}

const DOWNLOAD_TOKEN_TTL_SECONDS = 5 * 60;

export function issueDownloadToken(userId: string): string {
  return jwt.sign(
    { sub: userId, purpose: 'download' } satisfies DownloadTokenPayload,
    env.JWT_SECRET,
    { expiresIn: DOWNLOAD_TOKEN_TTL_SECONDS },
  );
}

export function verifyDownloadToken(token: string): DownloadTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === 'string') throw new Error('Unexpected token payload');
    const payload = decoded as unknown as DownloadTokenPayload;
    if (payload.purpose !== 'download' || !payload.sub) {
      throw new Error('Not a download token');
    }
    return payload;
  } catch {
    throw AppError.unauthorized('This download link is no longer valid');
  }
}
