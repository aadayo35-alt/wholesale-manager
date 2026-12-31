/**
 * Returns controller (sale returns and purchase returns).
 */
import type { Request, Response } from 'express';
import * as returnsService from '../services/returns.service.js';

export async function listSaleReturns(req: Request, res: Response): Promise<void> {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  res.json({ data: await returnsService.listSaleReturns({ page, pageSize }) });
}

export async function createSaleReturn(req: Request, res: Response): Promise<void> {
  const result = await returnsService.createSaleReturn(req.body, req.auth?.userId ?? null);
  res.status(201).json({ data: result });
}

export async function listPurchaseReturns(req: Request, res: Response): Promise<void> {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  res.json({ data: await returnsService.listPurchaseReturns({ page, pageSize }) });
}

export async function createPurchaseReturn(req: Request, res: Response): Promise<void> {
  const result = await returnsService.createPurchaseReturn(req.body, req.auth?.userId ?? null);
  res.status(201).json({ data: result });
}
