/**
 * Inventory controller.
 */
import type { Request, Response } from 'express';
import * as inventoryService from '../services/inventory.service.js';

export async function listInventory(req: Request, res: Response): Promise<void> {
  const { page, pageSize, search, categoryId, lowStockOnly } = req.query as unknown as {
    page: number;
    pageSize: number;
    search?: string;
    categoryId?: string;
    lowStockOnly?: boolean;
  };

  const result = await inventoryService.listInventory({
    page,
    pageSize,
    search,
    categoryId,
    lowStockOnly,
  });

  res.json({ data: result });
}

export async function getInventorySummary(req: Request, res: Response): Promise<void> {
  const { categoryId } = req.query as unknown as { categoryId?: string };
  res.json({ data: await inventoryService.inventorySummary(categoryId) });
}
