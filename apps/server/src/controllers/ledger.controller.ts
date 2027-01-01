/**
 * Ledger controller.
 */
import type { Request, Response } from 'express';
import * as ledgerService from '../services/ledger.service.js';

export async function getCustomerLedger(req: Request, res: Response): Promise<void> {
  const { partyId, from, to, entryType } = req.query as unknown as {
    partyId: string;
    from?: Date;
    to?: Date;
    entryType?: 'SALE' | 'PURCHASE' | 'PAYMENT' | 'SALE_RETURN' | 'PURCHASE_RETURN' | 'OPENING';
  };
  res.json({ data: await ledgerService.getCustomerLedger({ partyId, from, to, entryType }) });
}

export async function getSupplierLedger(req: Request, res: Response): Promise<void> {
  const { partyId, from, to, entryType } = req.query as unknown as {
    partyId: string;
    from?: Date;
    to?: Date;
    entryType?: 'SALE' | 'PURCHASE' | 'PAYMENT' | 'SALE_RETURN' | 'PURCHASE_RETURN' | 'OPENING';
  };
  res.json({ data: await ledgerService.getSupplierLedger({ partyId, from, to, entryType }) });
}
