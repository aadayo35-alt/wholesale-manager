/**
 * Express application factory.
 *
 * Kept separate from `index.ts` so the app can be imported by tests without
 * binding a port.
 */
import express, { type Application, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { existsSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { env } from './config/env.js';
import { apiRouter } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { botFilter } from './middleware/botFilter.js';
import { logger } from './lib/logger.js';

export function createApp(): Application {
  const app = express();

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');

  app.use(
    helmet({
      // The SPA is served by the API in production and by Vite in development.
      // A restrictive CSP would break the inline scripts and the service
      // worker registration, so the policy is set per deployment instead.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(
    cors({
      origin: env.corsOrigins === '*' ? true : env.corsOrigins,
      credentials: true,
    }),
  );

  // Brotli is preferred when the client supports it, gzip is the fallback.
  // Only sizeable responses are compressed so small JSON payloads are not
  // made larger than they already are.
  app.use(
    compression({
      threshold: 1024,
      brotli: {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
          [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: 8192,
        },
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, please slow down' } },
    }),
  );

  // Login attempts get a tighter limit to slow down brute-force attempts.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts, try again later' },
    },
  });
  app.use('/api/v1/auth/login', loginLimiter);

  // Crawlers and vulnerability scanners are rejected before they reach the
  // routes. Normal browsers, the PWA and the Tauri shell are unaffected.
  app.use('/api/v1', botFilter);

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      logger.debug('request', { method: req.method, path: req.path });
    }
    next();
  });

  app.use('/api/v1', apiRouter);

  // The API also serves the built web application, so a phone only needs a
  // single URL. In development the Vite dev server is used for hot reloading,
  // but serving the built bundle here as well keeps the preview and the
  // production installation identical (same origin, no hardcoded hosts).
  const webDist = path.resolve(env.repoRoot, 'apps', 'web', 'dist');
  if (existsSync(webDist)) {
    app.use(
      express.static(webDist, {
        index: false,
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          // The service worker and the HTML shell must never be cached for
          // long, otherwise clients keep an outdated application version.
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );

    // SPA fallback: any non-API route renders the React application.
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
