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

export async function deletePayment(req: Request, res: Response): Promise<void> {
  await paymentsService.deletePayment(req.params.id as string);
  res.status(204).send();
}
