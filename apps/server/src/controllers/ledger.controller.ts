/**
 * Ledger controller.
 */
import type { Request, Response } from 'express';
import * as ledgerService from '../services/ledger.service.js';

export async function getCustomerLedger(req: Request, res: Response): Promise<void> {
  const { partyId, from, to } = req.query as unknown as {
    partyId: string;
    from?: Date;
    to?: Date;
  };
  res.json({ data: await ledgerService.getCustomerLedger({ partyId, from, to }) });
}

export async function getSupplierLedger(req: Request, res: Response): Promise<void> {
  const { partyId, from, to } = req.query as unknown as {
    partyId: string;
    from?: Date;
    to?: Date;
  };
  res.json({ data: await ledgerService.getSupplierLedger({ partyId, from, to }) });
}
