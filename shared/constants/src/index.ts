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

/**
 * The names a pack of a product can have.
 *
 * A pack holds more than one piece, so the shopkeeper can write "2 cartons"
 * instead of counting the pieces.
 */
export const PACK_UNITS = ['CARTON', 'DOZEN', 'BOX', 'PACKET', 'BUNDLE', 'CRATE', 'BAG'] as const;

export type PackUnit = (typeof PACK_UNITS)[number];

/** Transaction statuses. */
export const PAYMENT_STATUS = ['PAID', 'PARTIAL', 'UNPAID'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUS)[number];

export const SALE_STATUS = ['COMPLETED', 'CANCELLED', 'HOLD'] as const;
export type SaleStatus = (typeof SALE_STATUS)[number];

/** Direction of a payment: money coming in from a customer or paid out. */
export const PAYMENT_DIRECTIONS = ['RECEIVE', 'PAY'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

/** How a payment was settled. */
export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'EASYPAISA', 'JAZZCASH', 'CARD'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Type of a manual stock correction. */
export const STOCK_ADJUSTMENT_TYPES = ['ADD', 'SUBTRACT', 'SET'] as const;
export type StockAdjustmentType = (typeof STOCK_ADJUSTMENT_TYPES)[number];

/**
 * The kinds of money the shop spends.
 *
 * EXPENSE is an expense of the shop, SALARY is a salary that is paid and RENT
 * is the rent of the shop. Each kind has its own account in the book.
 */
export const EXPENSE_KINDS = ['EXPENSE', 'SALARY', 'RENT'] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

/**
 * The ways an expense can be paid.
 *
 * Only the methods that move a real account of the shop are allowed: cash in
 * hand, the bank, Easypaisa and JazzCash. A cheque or a card is left out on
 * purpose, because the money of a cheque does not leave the cash of the shop
 * on the day the expense is written.
 */
export const EXPENSE_PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'EASYPAISA', 'JAZZCASH'] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

/**
 * The kinds of entry that appear in the khata of a customer or a supplier.
 *
 * An invoice adds to what is owed, a return and a payment take away from it.
 */
export const LEDGER_ENTRY_TYPES = [
  'SALE',
  'PURCHASE',
  'PAYMENT',
  'SALE_RETURN',
  'PURCHASE_RETURN',
  'ADVANCE',
  'OPENING',
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

/**
 * What a part of a payment can settle.
 *
 * One payment can spread over several invoices, so every part of it points at
 * a sale or at a purchase.
 */
export const ALLOCATION_TARGET_TYPES = ['SALE', 'PURCHASE'] as const;
export type AllocationTargetType = (typeof ALLOCATION_TARGET_TYPES)[number];

/**
 * The kinds of account the general ledger holds.
 *
 * `INVENTORY` is kept apart from `ASSET` so the reports can show the stock of
 * the shop on its own line.
 */
export const ACCOUNT_TYPES = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
  'INVENTORY',
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

/**
 * The codes of the chart of accounts.
 *
 * The code is the identity of an account, so the numbers are never reused.
 * The owner can add more accounts (a second bank account for example); the
 * ones below are the ones the book of the shop needs.
 */
export const ACCOUNT_CODES = {
  CASH: '1000',
  BANK: '1010',
  EASYPAISA: '1020',
  JAZZCASH: '1030',
  CUSTOMER_RECEIVABLES: '1100',
  CUSTOMER_ADVANCES: '1110',
  SUPPLIER_ADVANCES: '1200',
  INVENTORY: '1300',
  SUPPLIER_PAYABLES: '1500',
  UNAPPLIED_PAYMENTS: '1600',
  TAX_PAYABLE: '2100',
  OPENING_BALANCE_EQUITY: '3000',
  OWNER_CAPITAL: '3100',
  OWNER_DRAWINGS: '3200',
  SALES_REVENUE: '4000',
  SALES_RETURNS: '4100',
  COST_OF_GOODS_SOLD: '5000',
  PURCHASE_RETURNS: '5100',
  EXPENSES: '6000',
  SALARIES: '6100',
  RENT: '6200',
  INVENTORY_LOSS: '6300',
  CASH_OVER_SHORT: '6400',
  BANK_CHARGES: '6500',
} as const;

export type AccountCode = (typeof ACCOUNT_CODES)[keyof typeof ACCOUNT_CODES];

/** The account of the book that a kind of expense is written to. */
export const EXPENSE_KIND_ACCOUNTS: Record<ExpenseKind, string> = {
  EXPENSE: ACCOUNT_CODES.EXPENSES,
  SALARY: ACCOUNT_CODES.SALARIES,
  RENT: ACCOUNT_CODES.RENT,
};

/**
 * The kinds of entry that can be posted to the general ledger.
 *
 * The pair of `sourceType` and `sourceId` is unique, so a script can be run
 * twice without writing the same entry twice.
 */
export const JOURNAL_SOURCE_TYPES = [
  'OPENING',
  'SALE',
  'PURCHASE',
  'PAYMENT',
  'SALE_RETURN',
  'PURCHASE_RETURN',
  'ADJUSTMENT',
  'ALLOCATION',
  'EXPENSE',
  'SALARY',
  'RENT',
  'DEPOSIT',
  'WITHDRAWAL',
  'DAY_CLOSE',
  'REVERSAL',
] as const;

export type JournalSourceType = (typeof JOURNAL_SOURCE_TYPES)[number];

/**
 * The account a payment method is posted to.
 *
 * The owner can change the mapping of a method in the settings. A payment
 * whose method is not in the list cannot be posted to a cash or bank account;
 * it goes to `UNAPPLIED_PAYMENTS` until the method is known.
 */
export const PAYMENT_METHOD_ACCOUNTS: Record<string, string> = {
  CASH: ACCOUNT_CODES.CASH,
  BANK_TRANSFER: ACCOUNT_CODES.BANK,
  CHEQUE: ACCOUNT_CODES.BANK,
  EASYPAISA: ACCOUNT_CODES.EASYPAISA,
  JAZZCASH: ACCOUNT_CODES.JAZZCASH,
  CARD: ACCOUNT_CODES.BANK,
};

/** Reasons recorded on a stock adjustment. */
export const STOCK_ADJUSTMENT_REASONS = [
  'DAMAGE',
  'EXPIRY',
  'RECOUNT',
  'THEFT',
  'OPENING_STOCK',
  'SAMPLE',
  'OTHER',
] as const;
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number];

/** Type of stock movement recorded in the ledger. */
export const STOCK_MOVEMENT_TYPES = [
  'SALE',
  'PURCHASE',
  'ADJUSTMENT',
  'SALE_RETURN',
  'PURCHASE_RETURN',
  'OPENING',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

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
  PAYMENT_CREATED: 'payment:created',
  ADJUSTMENT_CREATED: 'adjustment:created',
  RETURN_CREATED: 'return:created',
  EXPENSE_CREATED: 'expense:created',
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
  { key: 'payments', label: 'Payments', path: '/payments', icon: 'Banknote', group: 'management' },
  {
    key: 'expenses',
    label: 'Expenses',
    path: '/expenses',
    icon: 'Receipt',
    group: 'management',
    roles: [ROLES.OWNER, ROLES.MANAGER],
  },
  { key: 'ledger', label: 'Ledger', path: '/ledger', icon: 'BookOpen', group: 'management' },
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
