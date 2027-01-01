/**
 * Sales controller.
 */
import type { Request, Response } from 'express';
import * as salesService from '../services/sales.service.js';
import * as cancellationService from '../services/cancellation.service.js';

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

export async function cancelSale(req: Request, res: Response): Promise<void> {
  await cancellationService.cancelSale(
    req.params.id as string,
    (req.body as { reason?: string | null } | undefined)?.reason ?? null,
    req.auth?.userId ?? null,
  );
  res.json({ data: await salesService.getSale(req.params.id as string) });
}
