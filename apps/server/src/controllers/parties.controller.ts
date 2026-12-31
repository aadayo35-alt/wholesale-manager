/**
 * Parties controller (customers and suppliers).
 */
import type { Request, Response } from 'express';
import * as partiesService from '../services/parties.service.js';

export async function listCustomers(_req: Request, res: Response): Promise<void> {
  res.json({ data: await partiesService.listCustomers() });
}

export async function createCustomer(req: Request, res: Response): Promise<void> {
  const customer = await partiesService.createCustomer(req.body);
  res.status(201).json({ data: customer });
}

export async function updateCustomer(req: Request, res: Response): Promise<void> {
  const customer = await partiesService.updateCustomer(req.params.id as string, req.body);
  res.json({ data: customer });
}

export async function deleteCustomer(req: Request, res: Response): Promise<void> {
  await partiesService.deactivateCustomer(req.params.id as string);
  res.status(204).send();
}

export async function listSuppliers(_req: Request, res: Response): Promise<void> {
  res.json({ data: await partiesService.listSuppliers() });
}

export async function createSupplier(req: Request, res: Response): Promise<void> {
  const supplier = await partiesService.createSupplier(req.body);
  res.status(201).json({ data: supplier });
}

export async function updateSupplier(req: Request, res: Response): Promise<void> {
  const supplier = await partiesService.updateSupplier(req.params.id as string, req.body);
  res.json({ data: supplier });
}

export async function deleteSupplier(req: Request, res: Response): Promise<void> {
  await partiesService.deactivateSupplier(req.params.id as string);
  res.status(204).send();
}
