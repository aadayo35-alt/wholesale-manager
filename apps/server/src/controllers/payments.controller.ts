/**
 * Payments controller.
 */
import type { Request, Response } from 'express';
import * as paymentsService from '../services/payments.service.js';

export async function listPayments(req: Request, res: Response): Promise<void> {
  const { page, pageSize, search } = req.query as unknown as {
    page: number;
    pageSize: number;
    search?: string;
  };
  const direction = req.query.direction as 'RECEIVE' | 'PAY' | undefined;

  res.json({
    data: await paymentsService.listPayments({ page, pageSize, search, direction }),
  });
}

export async function getPayment(req: Request, res: Response): Promise<void> {
  res.json({ data: await paymentsService.getPayment(req.params.id as string) });
}

export async function createPayment(req: Request, res: Response): Promise<void> {
  const payment = await paymentsService.createPayment(req.body, req.auth?.userId ?? null);
  res.status(201).json({ data: payment });
}

export async function listOpenInvoices(req: Request, res: Response): Promise<void> {
  const { customerId, supplierId, direction, limit } = req.query as unknown as {
    customerId?: string;
    supplierId?: string;
    direction?: 'RECEIVE' | 'PAY';
    limit: number;
  };

  res.json({
    data: await paymentsService.listOpenInvoices({ customerId, supplierId, direction, limit }),
  });
}

export async function allocatePayment(req: Request, res: Response): Promise<void> {
  const payment = await paymentsService.allocatePayment(
    req.params.id as string,
    req.body.allocations,
  );
  res.json({ data: payment });
}

export async function reversePayment(req: Request, res: Response): Promise<void> {
  const reason = (req.body?.reason ?? null) as string | null;
  await paymentsService.reversePayment(req.params.id as string, reason);
  res.status(204).send();
}
