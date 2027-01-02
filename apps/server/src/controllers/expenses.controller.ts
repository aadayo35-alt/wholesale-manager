/**
 * Expense controller.
 */
import type { Request, Response } from 'express';
import type { ExpenseListQuery } from '@wholesale/validation';
import * as expensesService from '../services/expenses.service.js';

export async function listExpenses(req: Request, res: Response): Promise<void> {
  const { page, pageSize, search, kind, from, to } = req.query as unknown as ExpenseListQuery;

  res.json({
    data: await expensesService.listExpenses({
      page,
      pageSize,
      search: search || undefined,
      kind: kind || undefined,
      from,
      to,
    }),
  });
}

export async function createExpense(req: Request, res: Response): Promise<void> {
  const expense = await expensesService.createExpense(req.body, req.auth?.userId ?? null);
  res.status(201).json({ data: expense });
}

export async function cancelExpense(req: Request, res: Response): Promise<void> {
  const expense = await expensesService.cancelExpense(
    req.params.id as string,
    (req.body?.reason ?? null) as string | null,
    req.auth?.userId ?? null,
  );
  res.json({ data: expense });
}
