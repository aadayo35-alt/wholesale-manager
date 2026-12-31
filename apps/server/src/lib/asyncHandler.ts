/**
 * Async route handler wrapper.
 *
 * Express 4 does not forward rejected promises to the error middleware, so
 * every asynchronous handler is wrapped with this helper. Without it an
 * unexpected failure would terminate the process instead of returning a
 * structured API error.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
