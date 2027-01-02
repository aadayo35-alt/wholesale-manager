/**
 * The backfill of the general ledger.
 *
 * The records that are already in the book - the invoices, the purchases, the
 * payments, the returns and the stock adjustments - get their journal entries
 * from this module. The opening balances of the shop (the cash and the bank
 * of the day the accounting starts) are posted once, in their own entries.
 *
 * Two rules make the run safe:
 *
 *  - **It can be run twice.** Every entry is written with a `sourceType` and a
 *    `sourceId`, and that pair is unique. A second run finds the entry and
 *    does nothing.
 *  - **It is all or nothing.** The whole run happens in one transaction. If
 *    anything does not balance, nothing is written.
 *
 * After the run the proof is shown: the balance of every customer and every
 * supplier against the party lines of the control account, the value of the
 * stock against the inventory account, the total of the debits against the
 * total of the credits.
 */
import { prisma } from '../lib/prisma.js';
import { ACCOUNT_CODES } from '@wholesale/constants';
import {
  accountCodeForPaymentMethod,
  ensureChartOfAccounts,
  postEntry,
  round2,
  type Tx,
} from './accounting.service.js';
import { adjustmentCostPerPiece } from './costing.js';

/**
 * The cash and the bank of the day the accounting starts.
 *
 * The owner has to tell these numbers. They are read from the environment so
 * that the shopkeeper can set them once:
 *
 *   OPENING_CASH, OPENING_BANK, OPENING_EASYPAISA, OPENING_JAZZCASH
 */
export function openingCashBalances(): {
  code: string;
  name: string;
  amount: number;
}[] {
  const wanted: { code: string; name: string; variable: string }[] = [
    { code: ACCOUNT_CODES.CASH, name: 'Cash in Hand', variable: 'OPENING_CASH' },
    { code: ACCOUNT_CODES.BANK, name: 'Bank', variable: 'OPENING_BANK' },
    { code: ACCOUNT_CODES.EASYPAISA, name: 'Easypaisa', variable: 'OPENING_EASYPAISA' },
    { code: ACCOUNT_CODES.JAZZCASH, name: 'JazzCash', variable: 'OPENING_JAZZCASH' },
  ];

  return wanted.map((account) => ({
    code: account.code,
    name: account.name,
    amount: round2(Number(process.env[account.variable] ?? 0) || 0),
  }));
}

/** One line of the proof: two numbers that have to be the same. */
export interface ProofRow {
  what: string;
  /** The number the book says. */
  books: number;
  /** The number it has to be. */
  expected: number;
  ok: boolean;
}

/** The result of a backfill run. */
export interface BackfillResult {
  /** The entries that were written by this run. */
  written: number;
  /** The entries that were already there. */
  skipped: number;
  /** The proof that nothing was lost. */
  proof: ProofRow[];
  /** True when every line of the proof agrees. */
  ok: boolean;
  /** The totals of the book after the run. */
  totals: { debit: number; credit: number };
}

/** The source id of an entry that belongs to a record of the shop. */
function sourceIdOf(type: string, id: string): string {
  return `${type}:${id}`;
}

/** A line of an entry that is about to be written. */
type Line = {
  accountCode: string;
  partyId?: string | null;
  debit?: number;
  credit?: number;
  memo?: string | null;
};

/* -------------------------------------------------------------------------- */
/* The records of the shop, in the shape the book needs                       */
/* -------------------------------------------------------------------------- */

/** One line of an invoice, with the value it has for the stock. */
interface ItemCost {
  productId: string;
  /** The money that leaves or enters the stock account. */
  cost: number;
}

interface SaleRecord {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  createdAt: Date;
  total: number;
  taxAmount: number;
  /** The money that was received on the invoice, as the invoice knows it. */
  paidAmount: number;
  items: ItemCost[];
}

interface PurchaseRecord {
  id: string;
  referenceNumber: string;
  supplierId: string | null;
  createdAt: Date;
  total: number;
  /** The money that was paid on the invoice, as the invoice knows it. */
  paidAmount: number;
  items: ItemCost[];
}

interface SaleReturnRecord {
  id: string;
  number: string;
  customerId: string | null;
  createdAt: Date;
  total: number;
  taxAmount: number;
  items: ItemCost[];
}

interface PurchaseReturnRecord {
  id: string;
  number: string;
  supplierId: string | null;
  createdAt: Date;
  total: number;
  items: ItemCost[];
}

interface AdjustmentRecord {
  id: string;
  number: string;
  productId: string;
  createdAt: Date;
  /** How much the stock changed. Positive means more, negative less. */
  delta: number;
  /** The money of the change, always a positive number. */
  amount: number;
}

/**
 * The cost of one piece of a product, at the moment the record was written.
 *
 * The old records of the shop do not carry the cost of the goods that were
 * sold, so the average cost of the product is used. For a product that was
 * bought at one price and sold at the same average, this is the same number.
 */
export function costOfPiece(
  pieceQuantity: number,
  unitCost: unknown,
  avgCost: unknown,
): number {
  const recorded = Number(unitCost ?? 0);
  const perPiece = recorded > 0 ? recorded : Number(avgCost ?? 0);
  return round2(pieceQuantity * perPiece);
}

/** Reads the sales of the shop into the shape the book needs. */
async function readSales(tx: Tx): Promise<SaleRecord[]> {
  const sales = await tx.sale.findMany({
    where: { status: { not: 'CANCELLED' } },
    include: { items: { include: { product: { select: { avgCost: true } } } } },
    orderBy: { createdAt: 'asc' },
  });

  return sales.map((sale) => ({
    id: sale.id,
    invoiceNumber: sale.invoiceNumber,
    customerId: sale.customerId,
    createdAt: sale.createdAt,
    total: Number(sale.total),
    taxAmount: Number(sale.taxAmount),
    paidAmount: Number(sale.paidAmount),
    items: sale.items.map((item) => ({
      productId: item.productId,
      cost: costOfPiece(item.pieceQuantity, item.unitCost, item.product.avgCost),
    })),
  }));
}

/** Reads the purchases of the shop into the shape the book needs. */
async function readPurchases(tx: Tx): Promise<PurchaseRecord[]> {
  const purchases = await tx.purchase.findMany({
    where: { status: { not: 'CANCELLED' } },
    include: { items: { include: { product: { select: { avgCost: true } } } } },
    orderBy: { createdAt: 'asc' },
  });

  return purchases.map((purchase) => ({
    id: purchase.id,
    referenceNumber: purchase.referenceNumber,
    supplierId: purchase.supplierId,
    createdAt: purchase.createdAt,
    total: Number(purchase.total),
    paidAmount: Number(purchase.paidAmount),
    // The stock of a purchase is worth what the bill says.
    items: purchase.items.map((item) => ({
      productId: item.productId,
      cost: round2(Number(item.total)),
    })),
  }));
}

/**
 * Reads the sale returns of the shop into the shape the book needs.
 *
 * The goods that came back are worth what they cost on the invoice they came
 * from, so the invoice is read as well. Only when the invoice cannot be found
 * - an old record without one - the average cost of the product is used.
 */
async function readSaleReturns(tx: Tx): Promise<SaleReturnRecord[]> {
  const returns = await tx.saleReturn.findMany({
    where: { status: { not: 'CANCELLED' } },
    include: {
      items: { include: { product: { select: { avgCost: true } } } },
      sale: { include: { items: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  return returns.map((saleReturn) => {
    const saleItems = saleReturn.sale?.items ?? [];

    return {
      id: saleReturn.id,
      number: saleReturn.number,
      customerId: saleReturn.customerId,
      createdAt: saleReturn.createdAt,
      total: Number(saleReturn.total),
      taxAmount: Number(saleReturn.taxAmount),
      items: saleReturn.items.map((item) => {
        // The cost of the goods comes from the line of the invoice they came
        // from, exactly like the live return does.
        const saleItem = saleItems.find((candidate) => candidate.productId === item.productId);
        const perPiece = saleItem
          ? Number(saleItem.unitCost)
          : Number(item.product.avgCost ?? 0);

        return {
          productId: item.productId,
          cost: round2(item.pieceQuantity * perPiece),
        };
      }),
    };
  });
}

/** Reads the purchase returns of the shop into the shape the book needs. */
async function readPurchaseReturns(tx: Tx): Promise<PurchaseReturnRecord[]> {
  const returns = await tx.purchaseReturn.findMany({
    where: { status: { not: 'CANCELLED' } },
    include: { items: { include: { product: { select: { avgCost: true } } } } },
    orderBy: { createdAt: 'asc' },
  });

  return returns.map((purchaseReturn) => ({
    id: purchaseReturn.id,
    number: purchaseReturn.number,
    supplierId: purchaseReturn.supplierId,
    createdAt: purchaseReturn.createdAt,
    total: Number(purchaseReturn.total),
    items: purchaseReturn.items.map((item) => ({
      productId: item.productId,
      cost: costOfPiece(item.pieceQuantity, item.unitCost, item.product.avgCost),
    })),
  }));
}

/**
 * Reads the stock adjustments of the shop into the shape the book needs.
 *
 * How much the stock changed is taken from the stock movement of the
 * adjustment: the movement carries the signed change of the stock, which is
 * the only place where the old balance before a recount is written down. When
 * a movement is missing, the change is worked out from the record itself:
 * goods that were added grew the stock, goods that were taken away shrank it.
 * A recount that has no movement cannot be worked out, so it is left alone.
 */
async function readAdjustments(tx: Tx): Promise<AdjustmentRecord[]> {
  const adjustments = await tx.stockAdjustment.findMany({
    include: { product: { select: { avgCost: true, purchasePrice: true } } },
    orderBy: { createdAt: 'asc' },
  });

  const movements = await tx.stockMovement.findMany({
    where: { type: 'ADJUSTMENT' },
    orderBy: { createdAt: 'asc' },
  });

  const movementOf = new Map<string, number>();
  for (const movement of movements) {
    if (!movement.reference) continue;
    // The first movement of a number is the one that belongs to the record.
    if (!movementOf.has(movement.reference)) {
      movementOf.set(movement.reference, movement.quantity);
    }
  }

  // The adjustments that are already in the book carry the value they were
  // written with, so the same value is used here. Without this the two books
  // would say different things about the same correction of the stock.
  const written = await tx.journalEntry.findMany({
    where: { sourceType: 'ADJUSTMENT' },
    include: { lines: { include: { account: { select: { code: true } } } } },
  });
  const writtenOf = new Map<string, number>();
  for (const entry of written) {
    const inventory = entry.lines.find(
      (line) => line.account.code === ACCOUNT_CODES.INVENTORY,
    );
    if (!inventory) continue;
    // A positive number means the stock grew, a negative one that it shrank.
    writtenOf.set(
      entry.sourceId,
      round2(Number(inventory.debit) - Number(inventory.credit)),
    );
  }

  return adjustments.map((adjustment) => {
    const sourceId = sourceIdOf('ADJUSTMENT', adjustment.id);
    const writtenAmount = writtenOf.get(sourceId);

    let delta: number;
    let amount: number;

    if (writtenAmount !== undefined) {
      // The adjustment is already in the book: its value is known.
      delta = writtenAmount >= 0 ? 1 : -1;
      amount = Math.abs(writtenAmount);
    } else {
      const movement = movementOf.get(adjustment.number);
      delta =
        movement !== undefined
          ? movement
          : adjustment.type === 'ADD'
            ? Number(adjustment.quantity)
            : adjustment.type === 'SUBTRACT'
              ? -Number(adjustment.quantity)
              : 0;

      // The cost of the goods follows the same rule as the live adjustment:
      // goods that are added are worth what they cost, goods that go out are
      // worth what the stock was worth.
      const cost = adjustmentCostPerPiece({
        type: adjustment.type,
        unitCost: Number(adjustment.unitCost ?? 0),
        avgCost: Number(adjustment.product.avgCost ?? 0),
        purchasePrice: Number(adjustment.product.purchasePrice ?? 0),
      });

      amount = round2(Math.abs(delta) * cost);
    }

    return {
      id: adjustment.id,
      number: adjustment.number,
      productId: adjustment.productId,
      createdAt: adjustment.createdAt,
      delta,
      amount,
    };
  });
}

/**
 * The money of the payments, and how much of it was used on the invoices.
 *
 * The amounts are taken from the allocation rows, because those are the rows
 * the shop's own invoices are balanced from. A payment that was undone is
 * left out.
 */
async function readPayments(tx: Tx): Promise<{
  payments: {
    id: string;
    number: string;
    direction: string;
    customerId: string | null;
    supplierId: string | null;
    amount: number;
    method: string;
    paidAt: Date;
    allocated: number;
  }[];
  /** The money of the payments that was used on every sale. */
  allocatedToSale: Map<string, number>;
  /** The money of the payments that was used on every purchase. */
  allocatedToPurchase: Map<string, number>;
}> {
  const payments = await tx.payment.findMany({
    where: { reversedAt: null },
    orderBy: { paidAt: 'asc' },
  });

  const allocations = await tx.paymentAllocation.findMany({
    include: { payment: { select: { reversedAt: true } } },
  });

  const allocatedByPayment = new Map<string, number>();
  const allocatedToSale = new Map<string, number>();
  const allocatedToPurchase = new Map<string, number>();

  const add = (map: Map<string, number>, key: string, amount: number) => {
    map.set(key, round2((map.get(key) ?? 0) + amount));
  };

  for (const allocation of allocations) {
    if (allocation.payment.reversedAt) continue;
    const amount = Number(allocation.amount);
    add(allocatedByPayment, allocation.paymentId, amount);
    if (allocation.saleId) add(allocatedToSale, allocation.saleId, amount);
    if (allocation.purchaseId) add(allocatedToPurchase, allocation.purchaseId, amount);
  }

  return {
    payments: payments.map((payment) => ({
      id: payment.id,
      number: payment.number,
      direction: payment.direction,
      customerId: payment.customerId,
      supplierId: payment.supplierId,
      amount: Number(payment.amount),
      method: payment.method,
      paidAt: payment.paidAt,
      allocated: allocatedByPayment.get(payment.id) ?? 0,
    })),
    allocatedToSale,
    allocatedToPurchase,
  };
}

/* -------------------------------------------------------------------------- */
/* The run                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Writes the entries of the records that are already in the book.
 *
 * The run happens in one transaction, so a mistake leaves the book untouched.
 */
export async function runBackfill(): Promise<BackfillResult> {
  const outcome = await prisma.$transaction(async (tx) => {
    await ensureChartOfAccounts(tx);

    let written = 0;
    let skipped = 0;

    const post = async (input: Parameters<typeof postEntry>[1]) => {
      const result = await postEntry(tx, input);
      if (result.skipped) skipped += 1;
      else written += 1;
    };

    const sales = await readSales(tx);
    const purchases = await readPurchases(tx);
    const saleReturns = await readSaleReturns(tx);
    const purchaseReturns = await readPurchaseReturns(tx);
    const adjustments = await readAdjustments(tx);
    const { payments, allocatedToSale, allocatedToPurchase } = await readPayments(tx);

    /* ---------------------------------------------------------------- */
    /* The opening balances of the cash and the bank                     */
    /* ---------------------------------------------------------------- */
    for (const account of openingCashBalances()) {
      if (account.amount <= 0) continue;
      await post({
        sourceType: 'OPENING',
        sourceId: sourceIdOf('OPENING-CASH', account.code),
        memo: `Opening balance of ${account.name}`,
        lines: [
          { accountCode: account.code, debit: account.amount },
          { accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY, credit: account.amount },
        ],
      });
    }

    /* ---------------------------------------------------------------- */
    /* The opening balances of the customers and the suppliers           */
    /* ---------------------------------------------------------------- */
    const customers = await tx.customer.findMany({
      select: { id: true, openingBalance: true },
    });
    for (const customer of customers) {
      const amount = round2(Number(customer.openingBalance));
      if (amount === 0) continue;
      await post({
        sourceType: 'OPENING',
        sourceId: sourceIdOf('OPENING-CUSTOMER', customer.id),
        memo: 'Balance the customer owed at the start of the accounting',
        lines: [
          {
            accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
            partyId: customer.id,
            debit: amount,
          },
          { accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY, credit: amount },
        ],
      });
    }

    const suppliers = await tx.supplier.findMany({
      select: { id: true, openingBalance: true },
    });
    for (const supplier of suppliers) {
      const amount = round2(Number(supplier.openingBalance));
      if (amount === 0) continue;
      await post({
        sourceType: 'OPENING',
        sourceId: sourceIdOf('OPENING-SUPPLIER', supplier.id),
        memo: 'Balance the shop owed to the supplier at the start of the accounting',
        lines: [
          { accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY, debit: amount },
          {
            accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
            partyId: supplier.id,
            credit: amount,
          },
        ],
      });
    }

    /* ---------------------------------------------------------------- */
    /* The stock the shop had before the first purchase                  */
    /* ---------------------------------------------------------------- */
    // The value of the opening stock is worked out from the stock that is
    // there now, minus everything that came in and plus everything that went
    // out since. This way the inventory account ends up with exactly the
    // value of the stock on the shelf, even when the average cost of a
    // product changed in the meantime.
    const openingValue = await openingStockValues({
      sales,
      purchases,
      saleReturns,
      purchaseReturns,
      adjustments,
    });

    for (const entry of openingValue) {
      if (entry.amount === 0) continue;
      const lines: Line[] =
        entry.amount > 0
          ? [
              { accountCode: ACCOUNT_CODES.INVENTORY, debit: entry.amount },
              {
                accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY,
                credit: entry.amount,
              },
            ]
          : [
              {
                accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY,
                debit: Math.abs(entry.amount),
              },
              { accountCode: ACCOUNT_CODES.INVENTORY, credit: Math.abs(entry.amount) },
            ];

      await post({
        sourceType: 'OPENING',
        sourceId: sourceIdOf('OPENING-STOCK', entry.productId),
        memo: `Stock of ${entry.productName} at the start of the accounting`,
        lines,
      });
    }

    /* ---------------------------------------------------------------- */
    /* The purchases                                                     */
    /* ---------------------------------------------------------------- */
    for (const purchase of purchases) {
      const stockAmount = round2(purchase.items.reduce((sum, item) => sum + item.cost, 0));
      // The bill and the stock are normally worth the same. When they are not,
      // the difference is written down as a cost, so the entry still balances.
      const difference = round2(purchase.total - stockAmount);

      const lines: Line[] = [
        { accountCode: ACCOUNT_CODES.INVENTORY, debit: stockAmount },
        {
          accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
          partyId: purchase.supplierId,
          credit: purchase.total,
        },
      ];
      if (difference > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.EXPENSES, credit: difference });
      } else if (difference < 0) {
        lines.push({ accountCode: ACCOUNT_CODES.EXPENSES, debit: -difference });
      }

      await post({
        sourceType: 'PURCHASE',
        sourceId: sourceIdOf('PURCHASE', purchase.id),
        date: purchase.createdAt,
        memo: `Purchase ${purchase.referenceNumber}`,
        lines,
      });

      // The amount that was paid without a payment record of its own. The
      // money went out, but no payment row says which account it came from,
      // so it waits in the unapplied account until the owner tells us.
      const legacy = legacyPaidOf(purchase.paidAmount, allocatedToPurchase.get(purchase.id) ?? 0);
      if (legacy > 0) {
        await post({
          sourceType: 'PAYMENT',
          sourceId: sourceIdOf('LEGACY-PURCHASE-PAID', purchase.id),
          date: purchase.createdAt,
          memo: `Amount paid on ${purchase.referenceNumber} without a payment record`,
          lines: [
            {
              accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
              partyId: purchase.supplierId,
              debit: legacy,
            },
            { accountCode: ACCOUNT_CODES.UNAPPLIED_PAYMENTS, credit: legacy },
          ],
        });
      }
    }

    /* ---------------------------------------------------------------- */
    /* The sales                                                         */
    /* ---------------------------------------------------------------- */
    for (const sale of sales) {
      const revenue = round2(sale.total - sale.taxAmount);
      const cost = round2(sale.items.reduce((sum, item) => sum + item.cost, 0));

      const lines: Line[] = [
        {
          accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
          partyId: sale.customerId,
          debit: sale.total,
        },
        { accountCode: ACCOUNT_CODES.SALES_REVENUE, credit: revenue },
      ];

      if (sale.taxAmount > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.TAX_PAYABLE, credit: sale.taxAmount });
      }
      if (cost > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.COST_OF_GOODS_SOLD, debit: cost });
        lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, credit: cost });
      }

      await post({
        sourceType: 'SALE',
        sourceId: sourceIdOf('SALE', sale.id),
        date: sale.createdAt,
        memo: `Invoice ${sale.invoiceNumber}`,
        lines,
      });

      // The amount that was paid at the counter without a payment record.
      const legacy = legacyPaidOf(sale.paidAmount, allocatedToSale.get(sale.id) ?? 0);
      if (legacy > 0) {
        await post({
          sourceType: 'PAYMENT',
          sourceId: sourceIdOf('LEGACY-SALE-PAID', sale.id),
          date: sale.createdAt,
          memo: `Amount received on ${sale.invoiceNumber} without a payment record`,
          lines: [
            { accountCode: ACCOUNT_CODES.UNAPPLIED_PAYMENTS, debit: legacy },
            {
              accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
              partyId: sale.customerId,
              credit: legacy,
            },
          ],
        });
      }
    }

    /* ---------------------------------------------------------------- */
    /* The payments that do have a record                                */
    /* ---------------------------------------------------------------- */
    for (const payment of payments) {
      const accountCode = accountCodeForPaymentMethod(payment.method);
      const allocated = round2(payment.allocated);
      const unallocated = round2(payment.amount - allocated);

      const lines: Line[] = [];

      if (payment.direction === 'RECEIVE') {
        lines.push({ accountCode, debit: payment.amount });
        if (allocated > 0) {
          lines.push({
            accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
            partyId: payment.customerId,
            credit: allocated,
          });
        }
        if (unallocated > 0) {
          lines.push({
            accountCode: ACCOUNT_CODES.CUSTOMER_ADVANCES,
            partyId: payment.customerId,
            credit: unallocated,
          });
        }
      } else {
        if (allocated > 0) {
          lines.push({
            accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
            partyId: payment.supplierId,
            debit: allocated,
          });
        }
        if (unallocated > 0) {
          lines.push({
            accountCode: ACCOUNT_CODES.SUPPLIER_ADVANCES,
            partyId: payment.supplierId,
            debit: unallocated,
          });
        }
        lines.push({ accountCode, credit: payment.amount });
      }

      await post({
        sourceType: 'PAYMENT',
        sourceId: sourceIdOf('PAYMENT', payment.id),
        date: payment.paidAt,
        memo: `Payment ${payment.number}`,
        lines,
      });
    }

    /* ---------------------------------------------------------------- */
    /* The returns                                                       */
    /* ---------------------------------------------------------------- */
    for (const saleReturn of saleReturns) {
      const net = round2(saleReturn.total - saleReturn.taxAmount);
      const cost = round2(saleReturn.items.reduce((sum, item) => sum + item.cost, 0));

      const lines: Line[] = [
        {
          accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
          partyId: saleReturn.customerId,
          credit: saleReturn.total,
        },
      ];
      if (saleReturn.taxAmount > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.TAX_PAYABLE, debit: saleReturn.taxAmount });
      }
      lines.push({ accountCode: ACCOUNT_CODES.SALES_RETURNS, debit: net });
      if (cost > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, debit: cost });
        lines.push({ accountCode: ACCOUNT_CODES.COST_OF_GOODS_SOLD, credit: cost });
      }

      await post({
        sourceType: 'SALE_RETURN',
        sourceId: sourceIdOf('SALE_RETURN', saleReturn.id),
        date: saleReturn.createdAt,
        memo: `Sale return ${saleReturn.number}`,
        lines,
      });
    }

    for (const purchaseReturn of purchaseReturns) {
      const cost = round2(purchaseReturn.items.reduce((sum, item) => sum + item.cost, 0));
      // The goods go back to the supplier, so the stock is worth less and the
      // shop owes the supplier less: the amount that is credited on the bill
      // is taken off the account of the supplier. When the bill says a
      // different amount than the goods are worth, the difference is written
      // to the account of the purchase returns.
      const difference = round2(purchaseReturn.total - cost);

      const lines: Line[] = [
        {
          accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
          partyId: purchaseReturn.supplierId,
          debit: purchaseReturn.total,
        },
      ];
      if (cost > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, credit: cost });
      }
      if (difference > 0) {
        lines.push({ accountCode: ACCOUNT_CODES.PURCHASE_RETURNS, credit: difference });
      } else if (difference < 0) {
        lines.push({ accountCode: ACCOUNT_CODES.PURCHASE_RETURNS, debit: -difference });
      }

      await post({
        sourceType: 'PURCHASE_RETURN',
        sourceId: sourceIdOf('PURCHASE_RETURN', purchaseReturn.id),
        date: purchaseReturn.createdAt,
        memo: `Purchase return ${purchaseReturn.number}`,
        lines,
      });
    }

    /* ---------------------------------------------------------------- */
    /* The stock adjustments                                             */
    /* ---------------------------------------------------------------- */
    for (const adjustment of adjustments) {
      if (adjustment.amount <= 0) continue;

      if (adjustment.delta > 0) {
        await post({
          sourceType: 'ADJUSTMENT',
          sourceId: sourceIdOf('ADJUSTMENT', adjustment.id),
          date: adjustment.createdAt,
          memo: `Stock added by ${adjustment.number}`,
          lines: [
            { accountCode: ACCOUNT_CODES.INVENTORY, debit: adjustment.amount },
            {
              accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY,
              credit: adjustment.amount,
            },
          ],
        });
        continue;
      }

      // A subtraction or a recount that lowered the stock is a loss of goods.
      await post({
        sourceType: 'ADJUSTMENT',
        sourceId: sourceIdOf('ADJUSTMENT', adjustment.id),
        date: adjustment.createdAt,
        memo: `Stock reduced by ${adjustment.number}`,
        lines: [
          { accountCode: ACCOUNT_CODES.INVENTORY_LOSS, debit: adjustment.amount },
          { accountCode: ACCOUNT_CODES.INVENTORY, credit: adjustment.amount },
        ],
      });
    }

    return { written, skipped };
  });

  const proof = await collectProof();
  const totals = await totalDebitsAndCredits();

  proof.push({
    what: 'Total debits against total credits',
    books: totals.debit,
    expected: totals.credit,
    ok: Math.abs(totals.debit - totals.credit) <= 0.001,
  });

  return {
    written: outcome.written,
    skipped: outcome.skipped,
    proof,
    ok: proof.every((row) => row.ok),
    totals,
  };
}

/**
 * The money of an invoice that was paid without a payment record.
 *
 * The invoice keeps the amount that was paid on it. When the money is traced
 * back to a payment row, the payment writes that entry. What is left over is
 * the money that the shop received but never wrote down - it is posted to the
 * unapplied account, so nothing is lost.
 */
function legacyPaidOf(paidAmount: number, allocated: number): number {
  return round2(paidAmount - allocated);
}
/* -------------------------------------------------------------------------- */
/* The opening stock                                                           */
/* -------------------------------------------------------------------------- */

/**
 * The value of the opening stock of every product.
 *
 * It is the value of the stock that is on the shelf now, minus everything
 * that came in (the purchases, the sale returns and the goods that were
 * added) and plus everything that went out (the sales, the purchase returns
 * and the goods that were written off).
 *
 * The numbers used here are the very same numbers that are posted to the
 * inventory account, so the inventory account ends up with exactly the value
 * of the stock on the shelf.
 */
export async function openingStockValues(records: {
  sales: SaleRecord[];
  purchases: PurchaseRecord[];
  saleReturns: SaleReturnRecord[];
  purchaseReturns: PurchaseReturnRecord[];
  adjustments: AdjustmentRecord[];
}): Promise<{ productId: string; productName: string; amount: number }[]> {
  const products = await prisma.product.findMany({
    select: { id: true, name: true, stockQuantity: true, avgCost: true },
  });

  const cameIn = new Map<string, number>();
  const wentOut = new Map<string, number>();

  const add = (map: Map<string, number>, key: string, amount: number) => {
    map.set(key, round2((map.get(key) ?? 0) + amount));
  };

  for (const purchase of records.purchases) {
    for (const item of purchase.items) add(cameIn, item.productId, item.cost);
  }
  for (const saleReturn of records.saleReturns) {
    for (const item of saleReturn.items) add(cameIn, item.productId, item.cost);
  }
  for (const sale of records.sales) {
    for (const item of sale.items) add(wentOut, item.productId, item.cost);
  }
  for (const purchaseReturn of records.purchaseReturns) {
    for (const item of purchaseReturn.items) add(wentOut, item.productId, item.cost);
  }
  for (const adjustment of records.adjustments) {
    if (adjustment.amount <= 0) continue;
    if (adjustment.delta > 0) add(cameIn, adjustment.productId, adjustment.amount);
    else add(wentOut, adjustment.productId, adjustment.amount);
  }

  return products.map((product) => {
    const onTheShelf = round2(product.stockQuantity * Number(product.avgCost));
    const amount = round2(
      onTheShelf - (cameIn.get(product.id) ?? 0) + (wentOut.get(product.id) ?? 0),
    );
    return { productId: product.id, productName: product.name, amount };
  });
}

/* -------------------------------------------------------------------------- */
/* The proof                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The proof that nothing was lost.
 *
 * Every customer and every supplier is compared with the party lines of the
 * control account, and the value of the stock with the inventory account.
 */
export async function collectProof(): Promise<ProofRow[]> {
  const proof: ProofRow[] = [];

  const customers = await prisma.customer.findMany({
    select: { id: true, name: true, balance: true },
    orderBy: { name: 'asc' },
  });
  for (const customer of customers) {
    const books = await partyLinesTotal(ACCOUNT_CODES.CUSTOMER_RECEIVABLES, customer.id);
    const expected = Number(customer.balance);
    proof.push({
      what: `Customer ${customer.name}`,
      books,
      expected,
      ok: round2(books - expected) === 0,
    });
  }

  const suppliers = await prisma.supplier.findMany({
    select: { id: true, name: true, balance: true },
    orderBy: { name: 'asc' },
  });
  for (const supplier of suppliers) {
    // A supplier is owed money, so the credit side is what the book shows.
    const books = -round2(await partyLinesTotal(ACCOUNT_CODES.SUPPLIER_PAYABLES, supplier.id));
    const expected = Number(supplier.balance);
    proof.push({
      what: `Supplier ${supplier.name}`,
      books,
      expected,
      ok: round2(books - expected) === 0,
    });
  }

  const products = await prisma.product.findMany({ select: { stockQuantity: true, avgCost: true } });
  const stockValue = round2(
    products.reduce((sum, product) => sum + product.stockQuantity * Number(product.avgCost), 0),
  );
  const inventoryAccount = await accountTotal(ACCOUNT_CODES.INVENTORY);
  proof.push({
    what: 'Value of the stock against the inventory account',
    books: inventoryAccount,
    expected: stockValue,
    ok: round2(inventoryAccount - stockValue) === 0,
  });

  return proof;
}

/** The sum of the party lines of one account for one customer or supplier. */
async function partyLinesTotal(accountCode: string, partyId: string): Promise<number> {
  const account = await prisma.account.findUnique({
    where: { code: accountCode },
    select: { id: true },
  });
  if (!account) return 0;

  const totals = await prisma.journalLine.aggregate({
    where: { accountId: account.id, partyId },
    _sum: { debit: true, credit: true },
  });
  return round2(Number(totals._sum.debit ?? 0) - Number(totals._sum.credit ?? 0));
}

/** The balance of one account, from its journal lines. */
async function accountTotal(accountCode: string): Promise<number> {
  const account = await prisma.account.findUnique({
    where: { code: accountCode },
    select: { id: true },
  });
  if (!account) return 0;

  const totals = await prisma.journalLine.aggregate({
    where: { accountId: account.id },
    _sum: { debit: true, credit: true },
  });
  return round2(Number(totals._sum.debit ?? 0) - Number(totals._sum.credit ?? 0));
}

/** The totals of the whole book. */
async function totalDebitsAndCredits(): Promise<{ debit: number; credit: number }> {
  const totals = await prisma.journalLine.aggregate({
    _sum: { debit: true, credit: true },
  });
  return {
    debit: round2(Number(totals._sum.debit ?? 0)),
    credit: round2(Number(totals._sum.credit ?? 0)),
  };
}
