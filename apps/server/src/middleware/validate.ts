/**
 * Zod request validation middleware.
 */
import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { AppError } from '../lib/errors.js';

interface ValidationTargets {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function validate(targets: ValidationTargets) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: Record<string, string[]> = {};

    for (const key of ['body', 'query', 'params'] as const) {
      const schema = targets[key];
      if (!schema) continue;
      const result = schema.safeParse(req[key]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          const field = issue.path.length > 0 ? issue.path.join('.') : key;
          details[field] = [...(details[field] ?? []), issue.message];
        }
      } else {
        // `req.query` is a getter in Express 5; assign to a shadow property instead.
        Object.defineProperty(req, key, { value: result.data, writable: true, configurable: true });
      }
    }

    if (Object.keys(details).length > 0) {
      next(AppError.badRequest('Validation failed', details));
      return;
    }

    next();
  };
}
