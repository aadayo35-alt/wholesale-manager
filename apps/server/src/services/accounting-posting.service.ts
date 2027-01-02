/**
 * The live postings of the general ledger.
 *
 * Every business record of the shop - a sale, a purchase, a payment, a return,
 * a correction of the stock - is written to the book by this module. The
 * postings are always called from inside the transaction of the business
 * record itself, so the record, the stock, the balance of the party and the
 * book either all happen or none of them happen.
 *
 * The shape of the book is simple:
 *
 *  - A sale makes the customer owe money and takes the goods out of the stock.
 *  - A purchase brings goods in and makes the shop owe the supplier money.
 *  - A payment moves the cash or the bank. The part of it that is not used on
 *    a bill stays on the account of the party as an advance.
 *  - An advance that is used on a bill is only moved from the advance account
 *    to the account of the bill. The cash does not move a second time.
 */
import { ACCOUNT_CODES, type JournalSourceType } from '@wholesale/constants';
import {
  accountCodeForPaymentMethod,
  postEntry,
  reverseEntry,
  round2,
  type JournalLineInput,
  type Tx,
} from './accounting.service.js';

/** The source id of the entry that belongs to a record of the shop. */
export function sourceIdOf(type: string, id: string): string {
  return `${type}:${id}`;
}

/** What is known about a sale when it is posted. */
export interface SalePosting {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  total: number;
  taxAmount: number;
  /** What the goods cost the shop when they were sold. */
  cost: number;
  date: Date;
}

/** What is known about a purchase when it is posted. */
export interface PurchasePosting {
  id: string;
  referenceNumber: string;
  supplierId: string | null;
  total: number;
  /** What the goods are worth; the bill and the stock are worth the same. */
  cost: number;
  date: Date;
}

/** What is known about a payment when it is posted. */
export interface PaymentPosting {
  id: string;
  number: string;
  direction: 'RECEIVE' | 'PAY';
  amount: number;
  method: string;
  customerId: string | null;
  supplierId: string | null;
  paidAt: Date;
  /** The part of the money that is used on bills. */
  allocated: number;
  /** The part of the money that is held as an advance. */
  unallocated: number;
}

/** Which party the money belongs to. */
export type AdvanceKind = 'CUSTOMER' | 'SUPPLIER';

/**
 * Writes the entry of a sale.
 *
 * The customer owes the whole invoice. The tax goes to the tax account and the
 * rest is revenue. The goods that went out of the stock cost the shop what
 * they cost, and that is what the sale costs the shop.
 */
export async function postSale(tx: Tx, sale: SalePosting): Promise<void> {
  const revenue = round2(sale.total - sale.taxAmount);

  const lines: JournalLineInput[] = [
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

  if (sale.cost > 0) {
    lines.push({ accountCode: ACCOUNT_CODES.COST_OF_GOODS_SOLD, debit: sale.cost });
    lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, credit: sale.cost });
  }

  await postEntry(tx, {
    date: sale.date,
    memo: `Invoice ${sale.invoiceNumber}`,
    sourceType: 'SALE',
    sourceId: sourceIdOf('SALE', sale.id),
    lines,
  });
}

/**
 * Writes the entry of a purchase.
 *
 * The goods come into the stock and the shop owes the supplier the bill.
 */
export async function postPurchase(tx: Tx, purchase: PurchasePosting): Promise<void> {
  const lines: JournalLineInput[] = [
    { accountCode: ACCOUNT_CODES.INVENTORY, debit: purchase.cost },
    {
      accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
      partyId: purchase.supplierId,
      credit: purchase.total,
    },
  ];

  // The bill and the stock are normally worth the same. When they are not,
  // the difference is written down as a cost, so the entry still balances.
  const difference = round2(purchase.total - purchase.cost);
  if (difference > 0) {
    lines.push({
      accountCode: ACCOUNT_CODES.EXPENSES,
      credit: difference,
      memo: 'Difference between the bill and the value of the goods',
    });
  } else if (difference < 0) {
    lines.push({
      accountCode: ACCOUNT_CODES.EXPENSES,
      debit: -difference,
      memo: 'Difference between the bill and the value of the goods',
    });
  }

  await postEntry(tx, {
    date: purchase.date,
    memo: `Purchase ${purchase.referenceNumber}`,
    sourceType: 'PURCHASE',
    sourceId: sourceIdOf('PURCHASE', purchase.id),
    lines,
  });
}

/**
 * Writes the entry of a payment.
 *
 * The cash or the bank moves exactly once, when the money is received or
 * paid. The part that is used on bills settles the account of the party; the
 * rest stays on the account of the party as an advance.
 */
export async function postPayment(tx: Tx, payment: PaymentPosting): Promise<void> {
  const cash = accountCodeForPaymentMethod(payment.method);
  const lines: JournalLineInput[] = [];

  if (payment.direction === 'RECEIVE') {
    lines.push({ accountCode: cash, debit: payment.amount });
    if (payment.allocated > 0) {
      lines.push({
        accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
        partyId: payment.customerId,
        credit: payment.allocated,
      });
    }
    if (payment.unallocated > 0) {
      lines.push({
        accountCode: ACCOUNT_CODES.CUSTOMER_ADVANCES,
        partyId: payment.customerId,
        credit: payment.unallocated,
      });
    }
  } else {
    if (payment.allocated > 0) {
      lines.push({
        accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
        partyId: payment.supplierId,
        debit: payment.allocated,
      });
    }
    if (payment.unallocated > 0) {
      lines.push({
        accountCode: ACCOUNT_CODES.SUPPLIER_ADVANCES,
        partyId: payment.supplierId,
        debit: payment.unallocated,
      });
    }
    lines.push({ accountCode: cash, credit: payment.amount });
  }

  await postEntry(tx, {
    date: payment.paidAt,
    memo: `Payment ${payment.number}`,
    sourceType: 'PAYMENT',
    sourceId: sourceIdOf('PAYMENT', payment.id),
    lines,
  });
}

/**
 * Makes sure that a payment is written to the book.
 *
 * A payment that is used as an advance has to be in the book before the
 * advance can be used on a bill: the money moves from the cash to the advance
 * account first, and only then from the advance account to the bill. A
 * payment that is already in the book is left alone, so the same payment is
 * never written twice.
 */
export async function ensurePaymentPosted(tx: Tx, payment: PaymentPosting): Promise<void> {
  const existing = await tx.journalEntry.findUnique({
    where: {
      sourceType_sourceId: {
        sourceType: 'PAYMENT',
        sourceId: sourceIdOf('PAYMENT', payment.id),
      },
    },
    select: { id: true },
  });
  if (existing) return;

  await postPayment(tx, payment);
}

/**
 * Writes the entry of an advance that is used on a bill.
 *
 * The money does not move again: it only leaves the advance account and
 * settles what is owed. For a customer the advance is a liability that becomes
 * a settled receivable, for a supplier the advance is an asset that becomes a
 * settled payable.
 */
export async function postAdvanceApplication(
  tx: Tx,
  options: {
    allocationId: string;
    kind: AdvanceKind;
    partyId: string | null;
    amount: number;
    date: Date;
    memo: string;
  },
): Promise<void> {
  const lines: JournalLineInput[] =
    options.kind === 'CUSTOMER'
      ? [
          {
            accountCode: ACCOUNT_CODES.CUSTOMER_ADVANCES,
            partyId: options.partyId,
            debit: options.amount,
          },
          {
            accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
            partyId: options.partyId,
            credit: options.amount,
          },
        ]
      : [
          {
            accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
            partyId: options.partyId,
            debit: options.amount,
          },
          {
            accountCode: ACCOUNT_CODES.SUPPLIER_ADVANCES,
            partyId: options.partyId,
            credit: options.amount,
          },
        ];

  await postEntry(tx, {
    date: options.date,
    memo: options.memo,
    sourceType: 'ALLOCATION',
    sourceId: sourceIdOf('ALLOCATION', options.allocationId),
    lines,
  });
}

/**
 * Writes the entry that puts the money of a cancelled bill back on the
 * account of the party as an advance.
 *
 * The bill is gone, so the money that was paid for it is not a payment any
 * more: it is money the shop holds for the party.
 */
export async function postAdvanceUnapplication(
  tx: Tx,
  options: {
    allocationId: string;
    kind: AdvanceKind;
    partyId: string | null;
    amount: number;
    date: Date;
    memo: string;
  },
): Promise<void> {
  const lines: JournalLineInput[] =
    options.kind === 'CUSTOMER'
      ? [
          {
            accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
            partyId: options.partyId,
            debit: options.amount,
          },
          {
            accountCode: ACCOUNT_CODES.CUSTOMER_ADVANCES,
            partyId: options.partyId,
            credit: options.amount,
          },
        ]
      : [
          {
            accountCode: ACCOUNT_CODES.SUPPLIER_ADVANCES,
            partyId: options.partyId,
            debit: options.amount,
          },
          {
            accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
            partyId: options.partyId,
            credit: options.amount,
          },
        ];

  await postEntry(tx, {
    date: options.date,
    memo: options.memo,
    sourceType: 'ALLOCATION',
    sourceId: sourceIdOf('UNALLOCATION', options.allocationId),
    lines,
  });
}

/** Writes the entry of a sale return. */
export async function postSaleReturn(
  tx: Tx,
  entry: {
    id: string;
    number: string;
    customerId: string | null;
    total: number;
    taxAmount: number;
    cost: number;
    date: Date;
  },
): Promise<void> {
  const net = round2(entry.total - entry.taxAmount);

  const lines: JournalLineInput[] = [
    {
      accountCode: ACCOUNT_CODES.CUSTOMER_RECEIVABLES,
      partyId: entry.customerId,
      credit: entry.total,
    },
  ];

  if (entry.taxAmount > 0) {
    lines.push({ accountCode: ACCOUNT_CODES.TAX_PAYABLE, debit: entry.taxAmount });
  }

  lines.push({ accountCode: ACCOUNT_CODES.SALES_RETURNS, debit: net });

  if (entry.cost > 0) {
    lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, debit: entry.cost });
    lines.push({ accountCode: ACCOUNT_CODES.COST_OF_GOODS_SOLD, credit: entry.cost });
  }

  await postEntry(tx, {
    date: entry.date,
    memo: `Sale return ${entry.number}`,
    sourceType: 'SALE_RETURN',
    sourceId: sourceIdOf('SALE_RETURN', entry.id),
    lines,
  });
}

/**
 * Writes the entry of a purchase return.
 *
 * The goods go back to the supplier, so the stock is worth less and the shop
 * owes the supplier less: the amount that is credited on the bill is taken
 * off the account of the supplier. When the bill says a different amount than
 * the goods are worth, the difference is written to the account of the
 * purchase returns.
 */
export async function postPurchaseReturn(
  tx: Tx,
  entry: {
    id: string;
    number: string;
    supplierId: string | null;
    total: number;
    cost: number;
    date: Date;
  },
): Promise<void> {
  const difference = round2(entry.total - entry.cost);

  const lines: JournalLineInput[] = [
    {
      accountCode: ACCOUNT_CODES.SUPPLIER_PAYABLES,
      partyId: entry.supplierId,
      debit: entry.total,
    },
  ];

  if (entry.cost > 0) {
    lines.push({ accountCode: ACCOUNT_CODES.INVENTORY, credit: entry.cost });
  }

  if (difference > 0) {
    lines.push({ accountCode: ACCOUNT_CODES.PURCHASE_RETURNS, credit: difference });
  } else if (difference < 0) {
    lines.push({ accountCode: ACCOUNT_CODES.PURCHASE_RETURNS, debit: -difference });
  }

  await postEntry(tx, {
    date: entry.date,
    memo: `Purchase return ${entry.number}`,
    sourceType: 'PURCHASE_RETURN',
    sourceId: sourceIdOf('PURCHASE_RETURN', entry.id),
    lines,
  });
}

/**
 * Writes the entry of a correction of the stock.
 *
 * Goods that are added are worth what they cost. Goods that are written off
 * are a loss of the shop.
 */
export async function postStockAdjustment(
  tx: Tx,
  adjustment: {
    id: string;
    number: string;
    /** Positive when the stock grew, negative when it shrank. */
    delta: number;
    amount: number;
    date: Date;
  },
): Promise<void> {
  if (adjustment.amount <= 0) return;

  const lines: JournalLineInput[] =
    adjustment.delta > 0
      ? [
          { accountCode: ACCOUNT_CODES.INVENTORY, debit: adjustment.amount },
          {
            accountCode: ACCOUNT_CODES.OPENING_BALANCE_EQUITY,
            credit: adjustment.amount,
          },
        ]
      : [
          { accountCode: ACCOUNT_CODES.INVENTORY_LOSS, debit: adjustment.amount },
          { accountCode: ACCOUNT_CODES.INVENTORY, credit: adjustment.amount },
        ];

  await postEntry(tx, {
    date: adjustment.date,
    memo:
      adjustment.delta > 0
        ? `Stock added by ${adjustment.number}`
        : `Stock reduced by ${adjustment.number}`,
    sourceType: 'ADJUSTMENT',
    sourceId: sourceIdOf('ADJUSTMENT', adjustment.id),
    lines,
  });
}

/**
 * Writes the entry of an expense, a salary or the rent.
 *
 * The money is spent on one account of the shop and it leaves one account of
 * the shop, so the entry has two lines:
 *
 *  - the expense account is debited, the money was spent,
 *  - the cash, the bank, Easypaisa or JazzCash is credited, the money left.
 *
 * The day of the entry is the day the money was spent, not the day the entry
 * was written.
 */
export async function postExpense(
  tx: Tx,
  expense: {
    id: string;
    number: string;
    kind: string;
    category: string;
    amount: number;
    /** The day the money was spent. */
    date: Date;
    /** The account the money was spent on. */
    accountCode: string;
    /** The way the money was paid. */
    paymentMethod: string;
  },
): Promise<void> {
  const amount = round2(expense.amount);
  if (amount <= 0) return;

  const cash = accountCodeForPaymentMethod(expense.paymentMethod);

  await postEntry(tx, {
    date: expense.date,
    memo: `${expense.kind === 'SALARY' ? 'Salary' : expense.kind === 'RENT' ? 'Rent' : 'Expense'} ${expense.number} - ${expense.category}`,
    sourceType: expense.kind as JournalSourceType,
    sourceId: sourceIdOf(expense.kind, expense.id),
    lines: [
      { accountCode: expense.accountCode, debit: amount },
      { accountCode: cash, credit: amount },
    ],
  });
}

/**
 * Writes the entry that undoes another one.
 *
 * The entry is looked up by the record it belongs to, so the caller does not
 * have to know its id. Nothing happens when the record has no entry.
 */
export async function reverseSource(
  tx: Tx,
  sourceType: string,
  sourceId: string,
  memo?: string,
): Promise<void> {
  const entry = await tx.journalEntry.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId } },
    select: { id: true },
  });
  if (!entry) return;

  await reverseEntry(tx, entry.id, { memo });
}
