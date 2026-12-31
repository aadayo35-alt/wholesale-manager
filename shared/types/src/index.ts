/**
 * Shared API contract types.
 *
 * These types describe every payload exchanged between the Express API and the
 * React client. Keeping them in one place guarantees that both sides agree on
 * the shape of the data.
 */

import type {
  BusinessCategory,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  Role,
  SaleStatus,
  StockAdjustmentReason,
  StockAdjustmentType,
  Unit,
} from '@wholesale/constants';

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
  purchasePrice: number;
  salePrice: number;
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
  balance: number;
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
  balance: number;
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
  unitPrice: number;
  discount: number;
  taxRate: number;
  total: number;
}

export interface Sale {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  customerName?: string | null;
  status: SaleStatus;
  paymentStatus: PaymentStatus;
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
  unitCost: number;
  total: number;
}

export interface Purchase {
  id: string;
  referenceNumber: string;
  supplierId: string | null;
  supplierName?: string | null;
  paymentStatus: PaymentStatus;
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

export interface Payment {
  id: string;
  number: string;
  direction: PaymentDirection;
  amount: number;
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
  paidAt: string;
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

export type LedgerEntryType =
  | 'SALE'
  | 'PURCHASE'
  | 'PAYMENT'
  | 'SALE_RETURN'
  | 'PURCHASE_RETURN'
  | 'OPENING';

export interface LedgerEntry {
  id: string;
  date: string;
  type: LedgerEntryType;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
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
  /** What the stock is sold for. */
  salePrice: number;
  /** Stock on hand multiplied by the purchase price - the real value of the stock. */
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
  /** The value of the stock at the purchase price. */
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
  /**
   * A short lived token that authorises the download of this report.
   *
   * The file is fetched by a plain link, so it cannot carry the session
   * header. The token proves that the request comes from a signed in user
   * and expires after a few minutes.
   */
  downloadToken?: string;
}
