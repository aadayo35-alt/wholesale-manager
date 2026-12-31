/**
 * Shared API contract types.
 *
 * These types describe every payload exchanged between the Express API and the
 * React client. Keeping them in one place guarantees that both sides agree on
 * the shape of the data.
 */

import type { BusinessCategory, PaymentStatus, Role, SaleStatus, Unit } from '@wholesale/constants';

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
  balance: number;
  createdAt: string;
  items?: PurchaseItem[];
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
