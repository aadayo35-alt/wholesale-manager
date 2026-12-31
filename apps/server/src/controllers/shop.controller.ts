/**
 * Shop profile controller.
 */
import type { Request, Response } from 'express';
import * as shopService from '../services/shop.service.js';

export async function getShop(_req: Request, res: Response): Promise<void> {
  const shop = await shopService.getShopProfile();
  res.json({ data: shop });
}

export async function getPublicConfig(_req: Request, res: Response): Promise<void> {
  const config = await shopService.getPublicConfig();
  res.json({ data: config });
}

export async function updateShop(req: Request, res: Response): Promise<void> {
  const input = req.body as Parameters<typeof shopService.updateShopProfile>[0];
  const shop = await shopService.updateShopProfile(input);
  res.json({ data: shop });
}
