/**
 * Dashboard controller.
 */
import type { Request, Response } from 'express';
import { getDashboardSummary } from '../services/dashboard.service.js';

export async function summary(_req: Request, res: Response): Promise<void> {
  const dashboard = await getDashboardSummary();
  res.json({ data: dashboard });
}
