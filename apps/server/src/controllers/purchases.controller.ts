/**
 * Purchases controller.
 */
import type { Request, Response } from 'express';
import * as purchasesService from '../services/purchases.service.js';
import * as cancellationService from '../services/cancellation.service.js';

export async function listPurchases(req: Request, res: Response): Promise<void> {
  const { page, pageSize, search } = req.query as unknown as {
    page: number;
    pageSize: number;
    search?: string;
  };
  res.json({ data: await purchasesService.listPurchases({ page, pageSize, search }) });
}

export async function getPurchase(req: Request, res: Response): Promise<void> {
  res.json({ data: await purchasesService.getPurchase(req.params.id as string) });
}

export async function createPurchase(req: Request, res: Response): Promise<void> {
  const purchase = await purchasesService.createPurchase(req.body, req.auth?.userId ?? null);
  res.status(201).json({ data: purchase });
}

export async function cancelPurchase(req: Request, res: Response): Promise<void> {
  await cancellationService.cancelPurchase(
    req.params.id as string,
    (req.body as { reason?: string | null } | undefined)?.reason ?? null,
    req.auth?.userId ?? null,
  );
  res.json({ data: await purchasesService.getPurchase(req.params.id as string) });
}
