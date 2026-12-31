/**
 * Shared constants used by both the web app and the server.
 * Anything that is part of the public API contract belongs here so the two
 * applications can never drift apart.
 */

export const APP_NAME = 'Wholesale Manager';

/** Roles supported by the authorisation layer. */
export const ROLES = {
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  CASHIER: 'CASHIER',
  STOCK_MANAGER: 'STOCK_MANAGER',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LIST: Role[] = Object.values(ROLES);

/** Business categories supported by the first installation. */
export const BUSINESS_CATEGORIES = [
  'Confectionery',
  'Grocery',
  'Cold Drinks',
  'Stationery',
] as const;

export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

/** Unit of measure used for stock items. */
export const UNITS = ['PIECE', 'PACKET', 'CARTON', 'KG', 'LITRE', 'BOX', 'DOZEN'] as const;

export type Unit = (typeof UNITS)[number];

/** Transaction statuses. */
export const PAYMENT_STATUS = ['PAID', 'PARTIAL', 'UNPAID'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUS)[number];

export const SALE_STATUS = ['COMPLETED', 'CANCELLED', 'HOLD'] as const;
export type SaleStatus = (typeof SALE_STATUS)[number];

/** Default currency for the installation. */
export const DEFAULT_CURRENCY = 'PKR';

/** Minimum length enforced for passwords at the API boundary. */
export const MIN_PASSWORD_LENGTH = 8;

/** Number of days a JWT remains valid. */
export const ACCESS_TOKEN_TTL = '12h';

/** Cookie name used to persist the session token for the PWA. */
export const AUTH_COOKIE_NAME = 'wm_session';

/** Socket.IO channel names. */
export const SOCKET_EVENTS = {
  DASHBOARD_UPDATED: 'dashboard:updated',
  STOCK_UPDATED: 'stock:updated',
  SALE_CREATED: 'sale:created',
  PURCHASE_CREATED: 'purchase:created',
} as const;

export type SocketEvent = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];

/** Navigation model shared by the sidebar and the mobile navigation. */
export interface NavigationItem {
  key: string;
  label: string;
  path: string;
  icon: string;
  group: 'main' | 'management' | 'system';
  roles?: Role[];
}

export const NAVIGATION: NavigationItem[] = [
  { key: 'dashboard', label: 'Dashboard', path: '/', icon: 'LayoutDashboard', group: 'main' },
  { key: 'products', label: 'Products', path: '/products', icon: 'Package', group: 'main' },
  { key: 'sales', label: 'Sales', path: '/sales', icon: 'ShoppingCart', group: 'main' },
  { key: 'purchases', label: 'Purchases', path: '/purchases', icon: 'Truck', group: 'main' },
  { key: 'inventory', label: 'Inventory', path: '/inventory', icon: 'Boxes', group: 'main' },
  { key: 'customers', label: 'Customers', path: '/customers', icon: 'Users', group: 'management' },
  { key: 'suppliers', label: 'Suppliers', path: '/suppliers', icon: 'Factory', group: 'management' },
  { key: 'reports', label: 'Reports', path: '/reports', icon: 'BarChart3', group: 'management' },
  { key: 'settings', label: 'Settings', path: '/settings', icon: 'Settings', group: 'system' },
];

/** Threshold used to flag low-stock items on the dashboard. */
export const LOW_STOCK_THRESHOLD = 10;

/** Pagination defaults for list endpoints. */
export const PAGINATION = {
  DEFAULT_PAGE_SIZE: 25,
  MAX_PAGE_SIZE: 200,
} as const;
