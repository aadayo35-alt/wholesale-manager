/**
 * Catalogue controller.
 */
import type { Request, Response } from 'express';
import * as catalogueService from '../services/catalogue.service.js';

export async function listCategories(_req: Request, res: Response): Promise<void> {
  res.json({ data: await catalogueService.listCategories() });
}

export async function listProducts(req: Request, res: Response): Promise<void> {
  const { page, pageSize, search, isActive, categoryId } = req.query as unknown as {
    page: number;
    pageSize: number;
    search?: string;
    isActive?: boolean;
    categoryId?: string;
  };
  const result = await catalogueService.listProducts({
    page,
    pageSize,
    search,
    isActive,
    categoryId,
  });
  res.json({ data: result });
}

export async function getProduct(req: Request, res: Response): Promise<void> {
  res.json({ data: await catalogueService.getProduct(req.params.id as string) });
}

export async function createProduct(req: Request, res: Response): Promise<void> {
  const product = await catalogueService.createProduct(req.body);
  res.status(201).json({ data: product });
}

export async function updateProduct(req: Request, res: Response): Promise<void> {
  const product = await catalogueService.updateProduct(req.params.id as string, req.body);
  res.json({ data: product });
}

export async function deleteProduct(req: Request, res: Response): Promise<void> {
  await catalogueService.deleteProduct(req.params.id as string);
  res.json({ data: { success: true } });
}
