/**
 * Tests for the error handling that turns a stale Prisma Client into a
 * message the shop can act on.
 */
import { describe, expect, test } from 'bun:test';
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { errorHandler } from '../src/middleware/error.js';

/** Runs the error handler and returns the JSON body it sent. */
function handle(error: unknown): { status: number; body: { error: { code: string; message: string } } } {
  let status = 0;
  let body: { error: { code: string; message: string } } = { error: { code: '', message: '' } };

  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(payload: { error: { code: string; message: string } }) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  errorHandler(error, {} as Request, res, () => undefined);

  return { status, body };
}

describe('stale Prisma Client', () => {
  test('turns the cryptic create error into an instruction', () => {
    const { status, body } = handle(
      new TypeError("Cannot read properties of undefined (reading 'create')"),
    );

    expect(status).toBe(500);
    expect(body.error.code).toBe('CLIENT_OUT_OF_DATE');
    expect(body.error.message).toContain('prisma generate');
  });

  test('leaves other errors untouched', () => {
    const { body } = handle(new Error('Something else went wrong'));

    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).not.toContain('prisma generate');
  });

  test('turns a missing column into an instruction', () => {
    const error = new Prisma.PrismaClientKnownRequestError('column does not exist', {
      code: 'P2022',
      clientVersion: '6.19.3',
      meta: { column: 'Sale.creditedAmount' },
    });

    const { status, body } = handle(error);

    expect(status).toBe(500);
    expect(body.error.code).toBe('DATABASE_OUT_OF_DATE');
    expect(body.error.message).toContain('Sale.creditedAmount');
    expect(body.error.message).toContain('db:deploy');
  });
});
