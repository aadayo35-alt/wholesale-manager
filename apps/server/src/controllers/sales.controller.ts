/**
 * Sales controller.
 */
import { appendFileSync } from 'node:fs';
import type { Request, Response } from 'express';
import * as salesService from '../services/sales.service.js';

function debugLog(event: unknown): void {
  try {
    appendFileSync('/tmp/sales-debug.log', `${new Date().toISOString()} ${JSON.stringify(event)}\n`);
  } catch {
    /* ignore */
  }
}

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
  debugLog({
    event: 'request',
    host: req.headers.host,
    origin: req.headers.origin,
    originHeader: req.headers['x-forwarded-host'],
    userAgent: req.headers['user-agent'],
    body: req.body,
    userId: req.auth?.userId ?? null,
  });
  try {
    const sale = await salesService.createSale(req.body, req.auth?.userId ?? null);
    debugLog({ event: 'success', saleId: sale.id, invoiceNumber: sale.invoiceNumber });
    res.status(201).json({ data: sale });
  } catch (error) {
    debugLog({
      event: 'error',
      name: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : null,
    });
    throw error;
  }
}
