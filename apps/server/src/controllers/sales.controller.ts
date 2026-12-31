/**
 * Sales controller.
 */
import type { Request, Response } from 'express';
import * as salesService from '../services/sales.service.js';

export async function listSales(req: Request, res: Response): Promise<void> {
  const { page, pageSize, search } = req.query as unknown as {
    page: number;
    pageSize: number;
    search?: string;
  };
  res.json({ data: await salesService.listSales({ page, pageSize, search }) });
}

export async function getSale(req: Request, res: Response): Promise<void> {
  res.json({ data: await salesService.getSale(req.params.id as string) });
}

export async function createSale(req: Request, res: Response): Promise<void> {
  const sale = await salesService.createSale(req.body, req.auth?.userId ?? null);
  res.status(201).json({ data: sale });
}
