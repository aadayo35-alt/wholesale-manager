/**
 * Shared API contract types.
 *
 * These types describe every payload exchanged between the Express API and the
 * React client. Keeping them in one place guarantees that both sides agree on
 * the shape of the data.
 */

import type {
  AccountCode,
  AccountType,
  BusinessCategory,
  ExpenseKind,
  ExpensePaymentMethod,
  JournalSourceType,
  LedgerEntryType,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  Role,
  SaleStatus,
  StockAdjustmentReason,
  StockAdjustmentType,
  Unit,
} from '@wholesale/constants';

export type { ExpenseKind, ExpensePaymentMethod, LedgerEntryType } from '@wholesale/constants';

/* -------------------------------------------------------------------------- */
/* General ledger                                                             */
/* -------------------------------------------------------------------------- */

/** One account of the chart of accounts. */
export interface GLAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  isCash: boolean;
  isBank: boolean;
  isActive: boolean;
  openingBalance: number;
  /** The balance of the account, taken from the journal lines. */
  balance: number;
}

/** One line of a journal entry. */
export interface GLJournalLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  partyId: string | null;
  partyName: string | null;
  debit: number;
  credit: number;
  memo: string | null;
}

/** One journal entry with its lines. */
export interface GLJournalEntry {
  id: string;
  number: string;
  date: string;
  memo: string | null;
  sourceType: JournalSourceType;
  sourceId: string;
  reversedByEntryId: string | null;
  createdByName: string | null;
  createdAt: string;
  totalDebit: number;
  totalCredit: number;
  lines: GLJournalLine[];
}

/** The balance of one account in the trial balance. */
export interface TrialBalanceRow {
  code: string;
  name: string;
  type: AccountType;
  debit: number;
  credit: number;
  balance: number;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]> | null;
    stack?: string;
  };
}

export interface ApiSuccess<T> {
  data: T;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/* -------------------------------------------------------------------------- */
/* Health                                                                     */
/* -------------------------------------------------------------------------- */

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  uptimeSeconds: number;
  timestamp: string;
  checks: {
    database: {
      status: 'up' | 'down';
      latencyMs: number;
      message?: string;
      /// The name of the database the server is connected to. The browser
      /// verification scripts use it to make sure they never write into the
      /// database of the shop.
      name?: string;
    };
  };
}

/* -------------------------------------------------------------------------- */
/* Shop                                                                       */
/* -------------------------------------------------------------------------- */

export interface ShopProfile {
  id: string;
  name: string;
  legalName: string | null;
  ownerName: string;
  phone: string;
  secondaryPhone: string | null;
  email: string | null;
  address: string;
  city: string;
  province: string | null;
  country: string;
  currency: string;
  categories: BusinessCategory[];
  taxIdentifier: string | null;
  logoUrl: string | null;
  invoicePrefix: string;
  fiscalYearStartMonth: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Public configuration the client needs before authenticating. */
export interface PublicShopConfig {
  productName: string;
  shop: ShopProfile;
  features: {
    [key: string]: boolean;
  };
}

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
  token: string;
  expiresAt: string;
  shop: ShopProfile;
}

export interface CurrentUserResponse {
  user: AuthUser;
  shop: ShopProfile;
}

/* -------------------------------------------------------------------------- */
/* Catalogue                                                                  */
/* -------------------------------------------------------------------------- */

export interface Category {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  isActive: boolean;
  productCount?: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  categoryId: string | null;
  categoryName?: string | null;
  unit: Unit;
  /** How many pieces one pack holds. One means the product is only sold in pieces. */
  packSize: number;
  /** The name of the pack ("CARTON", "DOZEN", ...). */
  packUnit: string | null;
  purchasePrice: number;
  salePrice: number;
  /** The weighted average cost of one piece. */
  avgCost: number;
  taxRate: number;
  stockQuantity: number;
  reorderLevel: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Parties                                                                    */
/* -------------------------------------------------------------------------- */

export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  address: string | null;
  openingBalance: number;
  /** The closing balance of the khata: what the customer still owes. */
  balance: number;
  /**
   * The money the customer has paid in advance: what the shop holds for the
   * customer and owes back on the next bill.
   */
  advanceBalance: number;
  isActive: boolean;
  createdAt: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  address: string | null;
  openingBalance: number;
  /** The closing balance of the khata: what the shop still owes the supplier. */
  balance: number;
  /**
   * The money the shop has paid the supplier in advance: what the supplier
   * holds for the shop.
   */
  advanceBalance: number;
  isActive: boolean;
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Transactions                                                               */
/* -------------------------------------------------------------------------- */

export interface SaleItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  /** The same quantity in pieces. */
  pieceQuantity: number;
  /** The unit the quantity was entered in. */
  unitLabel: string;
  unitPrice: number;
  discount: number;
  taxRate: number;
  total: number;
  /** The cost of one piece at the moment of the sale. */
  unitCost: number;
}

export interface Sale {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName?: string | null;
  status: SaleStatus;
  paymentStatus: PaymentStatus;
  /** Set when the invoice was cancelled. */
  cancelledAt?: string | null;
  cancelReason?: string | null;
  subtotal: number;
  discount: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  creditedAmount: number;
  balance: number;
  createdAt: string;
  items?: SaleItem[];
}

export interface PurchaseItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  /** The same quantity in pieces. */
  pieceQuantity: number;
  /** The unit the quantity was entered in. */
  unitLabel: string;
  unitCost: number;
  total: number;
}

export interface Purchase {
  id: string;
  referenceNumber: string;
  supplierId: string | null;
  supplierName?: string | null;
  paymentStatus: PaymentStatus;
  /** Set when the purchase was cancelled. */
  cancelledAt?: string | null;
  cancelReason?: string | null;
  subtotal: number;
  total: number;
  paidAmount: number;
  creditedAmount: number;
  balance: number;
  createdAt: string;
  items?: PurchaseItem[];
}

/* -------------------------------------------------------------------------- */
/* Payments                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * A part of a payment that settles one invoice.
 *
 * One payment can settle several invoices and one invoice can be settled by
 * several payments, so the money is written down as allocations.
 */
export interface PaymentAllocation {
  id: string;
  paymentId: string;
  /** The invoice this part of the money settles. */
  saleId: string | null;
  invoiceNumber: string | null;
  purchaseId: string | null;
  purchaseReference: string | null;
  amount: number;
  createdAt: string;
}

/**
 * An invoice that still has money owed on it.
 *
 * This is what the shopkeeper picks from when a payment is spread over more
 * than one invoice.
 */
export interface OpenInvoice {
  id: string;
  kind: 'SALE' | 'PURCHASE';
  /** The invoice number or the purchase reference. */
  reference: string;
  partyId: string | null;
  partyName: string | null;
  total: number;
  paidAmount: number;
  balance: number;
  createdAt: string;
}

export interface Payment {
  id: string;
  number: string;
  direction: PaymentDirection;
  amount: number;
  /** The part of the payment that is allocated to invoices. */
  allocatedAmount: number;
  /** The part of the payment that is still an advance on the account. */
  unallocatedAmount: number;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  saleId: string | null;
  invoiceNumber: string | null;
  purchaseId: string | null;
  purchaseReference: string | null;
  customerId: string | null;
  customerName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  /** The invoices this payment settles. */
  allocations?: PaymentAllocation[];
  /** Set when the payment was undone. */
  reversedAt?: string | null;
  reversalReason?: string | null;
  paidAt: string;
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Expenses                                                                    */
/* -------------------------------------------------------------------------- */

export interface Expense {
  id: string;
  number: string;
  /** EXPENSE, SALARY or RENT. */
  kind: ExpenseKind;
  category: string;
  amount: number;
  /** The day the money was spent. */
  expenseDate: string;
  note: string | null;
  paymentMethod: ExpensePaymentMethod;
  /** The account of the book the money was spent on. */
  accountCode: string;
  /** ACTIVE while the expense is in the book, CANCELLED after it was undone. */
  status: string;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Stock adjustments                                                          */
/* -------------------------------------------------------------------------- */

export interface StockAdjustment {
  id: string;
  number: string;
  productId: string;
  productName: string;
  sku: string;
  type: StockAdjustmentType;
  quantity: number;
  balanceAfter: number;
  reason: StockAdjustmentReason;
  /** The cost of one piece, when stock was added. */
  unitCost: number;
  notes: string | null;
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Returns                                                                    */
/* -------------------------------------------------------------------------- */

export interface SaleReturnItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  total: number;
}

export interface SaleReturn {
  id: string;
  number: string;
  saleId: string | null;
  invoiceNumber: string | null;
  customerId: string | null;
  customerName: string | null;
  subtotal: number;
  taxAmount: number;
  total: number;
  notes: string | null;
  createdAt: string;
  items: SaleReturnItem[];
}

export interface PurchaseReturnItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitCost: number;
  total: number;
}

export interface PurchaseReturn {
  id: string;
  number: string;
  purchaseId: string | null;
  referenceNumber: string | null;
  supplierId: string | null;
  supplierName: string | null;
  subtotal: number;
  total: number;
  notes: string | null;
  createdAt: string;
  items: PurchaseReturnItem[];
}

/* -------------------------------------------------------------------------- */
/* Ledger                                                                     */
/* -------------------------------------------------------------------------- */

export interface LedgerEntry {
  id: string;
  date: string;
  type: LedgerEntryType;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  /**
   * Set on an advance line: how much the advance of the party changed. A
   * positive number means the shop holds more of the money of the party.
   */
  advanceAmount?: number;
  /** The advance of the party after this line. */
  advanceBalance?: number;
}

export interface PartyLedger {
  partyType: 'CUSTOMER' | 'SUPPLIER';
  partyId: string;
  partyName: string;
  partyCode: string;
  phone: string | null;
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  /** The money the party holds as an advance, shown on its own line. */
  advanceBalance: number;
  entries: LedgerEntry[];
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                  */
/* -------------------------------------------------------------------------- */

export interface DashboardStat {
  key: string;
  label: string;
  value: number;
  format: 'currency' | 'number';
  hint?: string;
  trend?: number | null;
}

export interface RecentTransaction {
  id: string;
  type: 'SALE' | 'PURCHASE';
  reference: string;
  partyName: string | null;
  total: number;
  status: PaymentStatus;
  createdAt: string;
}

export interface LowStockItem {
  id: string;
  sku: string;
  name: string;
  stockQuantity: number;
  reorderLevel: number;
  unit: Unit;
  categoryName: string | null;
}

export interface DashboardSummary {
  /** True when the dashboard contains live database records. */
  hasLiveData: boolean;
  stats: DashboardStat[];
  recentTransactions: RecentTransaction[];
  lowStockItems: LowStockItem[];
  salesTrend: { date: string; total: number }[];
  generatedAt: string;
}

export interface DashboardSummaryResponse {
  data: DashboardSummary;
}

/* Inventory                                                                  */

export type StockState = 'OUT' | 'LOW' | 'OK';

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  unit: Unit;
  categoryId: string | null;
  categoryName: string | null;
  stockQuantity: number;
  reorderLevel: number;
  /** What the stock cost the shop when it was bought. */
  purchasePrice: number;
  /** What one piece really cost, averaged over everything that is in the stock. */
  avgCost: number;
  /** What the stock is sold for. */
  salePrice: number;
  /** Stock on hand multiplied by the average cost - the real value of the stock. */
  costValue: number;
  /** Stock on hand multiplied by the sale price - the value if it is all sold. */
  retailValue: number;
  state: StockState;
  updatedAt: string;
}

export interface InventorySummary {
  /** Number of products that carry stock. */
  productCount: number;
  /** Sum of all quantities on hand. */
  totalQuantity: number;
  /** The value of the stock at the average cost. */
  totalCostValue: number;
  /** The value of the stock at the sale price. */
  totalRetailValue: number;
  lowStockCount: number;
  outOfStockCount: number;
}

/* -------------------------------------------------------------------------- */
/* Reports                                                                    */
/* -------------------------------------------------------------------------- */

export type ReportType = 'SALES' | 'PURCHASES' | 'INVENTORY' | 'CUSTOMER_LEDGER' | 'SUPPLIER_LEDGER';

export interface ReportFilter {
  from?: string;
  to?: string;
  partyId?: string;
}

export interface ReportRow {
  [column: string]: string | number | null;
}

export interface ReportDefinition {
  type: ReportType;
  title: string;
  columns: string[];
  rows: ReportRow[];
  totals: Record<string, number>;
  generatedAt: string;
}
