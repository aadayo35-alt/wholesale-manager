/**
 * Stock adjustment controller.
 */
import type { Request, Response } from 'express';
import * as adjustmentsService from '../services/adjustments.service.js';

export async function listAdjustments(req: Request, res: Response): Promise<void> {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const productId = req.query.productId as string | undefined;

  res.json({
    data: await adjustmentsService.listStockAdjustments({ page, pageSize, productId }),
  });
}

export async function createAdjustment(req: Request, res: Response): Promise<void> {
  const adjustment = await adjustmentsService.createStockAdjustment(
    req.body,
    req.auth?.userId ?? null,
  );
  res.status(201).json({ data: adjustment });
}
