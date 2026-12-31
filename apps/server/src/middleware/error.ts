/**
 * Global error handling and 404 middleware.
 */
import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} does not exist`,
    },
  });
}

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred';
  let details: Record<string, string[]> | null = null;

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (error instanceof ZodError) {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    details = error.flatten().fieldErrors as Record<string, string[]>;
  } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      statusCode = 409;
      code = 'CONFLICT';
      message = 'A record with these unique values already exists';
      const target = error.meta?.target as string[] | string | undefined;
      details = target ? { [String(target)]: ['Must be unique'] } : null;
    } else if (error.code === 'P2025') {
      statusCode = 404;
      code = 'NOT_FOUND';
      message = 'Record not found';
    } else if (error.code === 'P2022') {
      // The database is missing a column of the schema. This happens when a
      // migration was not applied on this computer.
      statusCode = 500;
      code = 'DATABASE_OUT_OF_DATE';
      const column = (error.meta as { column?: string } | undefined)?.column ?? 'a required column';
      message =
        `The database is missing the column "${column}". Run "bun run db:deploy" in apps/server and start the server again.`;
    } else {
      logger.error('Prisma error', { code: error.code, message: error.message });
    }
  } else if (error instanceof Error) {
    logger.error('Unhandled error', { message: error.message, stack: error.stack });
    message = env.isProduction ? 'An unexpected error occurred' : error.message;

    // A stale generated Prisma Client is the one failure the shop cannot
    // understand from the message alone, so it is translated into something
    // actionable.
    if (/reading 'create'/.test(error.message)) {
      code = 'CLIENT_OUT_OF_DATE';
      message =
        'The server database client is out of date. Run "bunx prisma generate" in apps/server and restart the server.';
    }
  }

  res.status(statusCode).json({
    error: {
      code,
      message,
      details,
      ...(env.isDevelopment && error instanceof Error ? { stack: error.stack } : {}),
    },
  });
}
