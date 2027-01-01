/**
 * Reports service.
 *
 * Builds the report datasets and renders them as Excel workbooks or PDF
 * documents. All figures come from live database records; nothing is faked.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import type { ReportDefinition, ReportRow, ReportType } from '@wholesale/types';

export interface ReportOptions {
  type: ReportType;
  from?: Date | null;
  to?: Date | null;
  partyId?: string | null;
}

const REPORT_TITLES: Record<ReportType, string> = {
  SALES: 'Sales Report',
  PURCHASES: 'Purchase Report',
  INVENTORY: 'Inventory Report',
  CUSTOMER_LEDGER: 'Customer Ledger',
  SUPPLIER_LEDGER: 'Supplier Ledger',
};

function buildDateFilter(from?: Date | null, to?: Date | null): Record<string, unknown> {
  if (!from && !to) return {};
  const createdAt: { gte?: Date; lte?: Date } = {};
  if (from) createdAt.gte = from;
  if (to) {
    const end = new Date(to);
    end.setHours(23, 59, 59, 999);
    createdAt.lte = end;
  }
  return { createdAt };
}

export async function buildReport(options: ReportOptions): Promise<ReportDefinition> {
  switch (options.type) {
    case 'SALES':
      return buildSalesReport(options);
    case 'PURCHASES':
      return buildPurchasesReport(options);
    case 'INVENTORY':
      return buildInventoryReport();
    case 'CUSTOMER_LEDGER':
      return buildLedgerReport(options, 'CUSTOMER');
    case 'SUPPLIER_LEDGER':
      return buildLedgerReport(options, 'SUPPLIER');
    default:
      throw AppError.badRequest('Unknown report type');
  }
}

async function buildSalesReport(options: ReportOptions): Promise<ReportDefinition> {
  // Only the item count is reported, so the item rows (and the joined product
  // rows behind them) are counted in the database instead of being loaded.
  const sales = await prisma.sale.findMany({
    where: { status: 'COMPLETED', ...buildDateFilter(options.from, options.to) },
    select: {
      createdAt: true,
      invoiceNumber: true,
      subtotal: true,
      discount: true,
      taxAmount: true,
      total: true,
      paidAmount: true,
      balance: true,
      paymentStatus: true,
      customer: { select: { name: true } },
      _count: { select: { items: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const rows: ReportRow[] = sales.map((sale) => ({
    Date: sale.createdAt.toISOString().slice(0, 10),
    Invoice: sale.invoiceNumber,
    Customer: sale.customer?.name ?? 'Walk-in customer',
    Items: sale._count.items,
    Subtotal: Number(sale.subtotal),
    Discount: Number(sale.discount),
    Tax: Number(sale.taxAmount),
    Total: Number(sale.total),
    Paid: Number(sale.paidAmount),
    Balance: Number(sale.balance),
    Status: sale.paymentStatus,
  }));

  const totals = {
    count: sales.length,
    subtotal: sum(rows, 'Subtotal'),
    tax: sum(rows, 'Tax'),
    total: sum(rows, 'Total'),
    paid: sum(rows, 'Paid'),
    balance: sum(rows, 'Balance'),
  };

  return {
    type: 'SALES',
    title: REPORT_TITLES.SALES,
    columns: ['Date', 'Invoice', 'Customer', 'Items', 'Subtotal', 'Discount', 'Tax', 'Total', 'Paid', 'Balance', 'Status'],
    rows,
    totals,
    generatedAt: new Date().toISOString(),
  };
}

async function buildPurchasesReport(options: ReportOptions): Promise<ReportDefinition> {
  const purchases = await prisma.purchase.findMany({
    where: { status: 'COMPLETED', ...buildDateFilter(options.from, options.to) },
    select: {
      createdAt: true,
      referenceNumber: true,
      subtotal: true,
      total: true,
      paidAmount: true,
      balance: true,
      paymentStatus: true,
      supplier: { select: { name: true } },
      _count: { select: { items: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const rows: ReportRow[] = purchases.map((purchase) => ({
    Date: purchase.createdAt.toISOString().slice(0, 10),
    Reference: purchase.referenceNumber,
    Supplier: purchase.supplier?.name ?? 'Unnamed supplier',
    Items: purchase._count.items,
    Subtotal: Number(purchase.subtotal),
    Total: Number(purchase.total),
    Paid: Number(purchase.paidAmount),
    Balance: Number(purchase.balance),
    Status: purchase.paymentStatus,
  }));

  const totals = {
    count: purchases.length,
    subtotal: sum(rows, 'Subtotal'),
    total: sum(rows, 'Total'),
    paid: sum(rows, 'Paid'),
    balance: sum(rows, 'Balance'),
  };

  return {
    type: 'PURCHASES',
    title: REPORT_TITLES.PURCHASES,
    columns: ['Date', 'Reference', 'Supplier', 'Items', 'Subtotal', 'Total', 'Paid', 'Balance', 'Status'],
    rows,
    totals,
    generatedAt: new Date().toISOString(),
  };
}

async function buildInventoryReport(): Promise<ReportDefinition> {
  const products = await prisma.product.findMany({
    select: {
      sku: true,
      name: true,
      unit: true,
      stockQuantity: true,
      reorderLevel: true,
      purchasePrice: true,
      avgCost: true,
      salePrice: true,
      category: { select: { name: true } },
    },
    orderBy: { name: 'asc' },
  });

  const rows: ReportRow[] = products.map((product) => ({
    SKU: product.sku,
    Product: product.name,
    Category: product.category?.name ?? 'Uncategorised',
    Unit: product.unit,
    Stock: product.stockQuantity,
    ReorderLevel: product.reorderLevel,
    PurchasePrice: Number(product.purchasePrice),
    AvgCost: Number(product.avgCost),
    SalePrice: Number(product.salePrice),
    // The stock is valued at the weighted average cost, which is what the
    // goods in the stock really cost.
    StockValue: Number(product.avgCost) * product.stockQuantity,
    Status:
      product.stockQuantity === 0
        ? 'OUT OF STOCK'
        : product.stockQuantity <= product.reorderLevel
          ? 'LOW'
          : 'OK',
  }));

  const totals = {
    count: products.length,
    stockValue: sum(rows, 'StockValue'),
    lowStock: rows.filter((row) => row.Status === 'LOW' || row.Status === 'OUT OF STOCK').length,
  };

  return {
    type: 'INVENTORY',
    title: REPORT_TITLES.INVENTORY,
    columns: ['SKU', 'Product', 'Category', 'Unit', 'Stock', 'ReorderLevel', 'PurchasePrice', 'AvgCost', 'SalePrice', 'StockValue', 'Status'],
    rows,
    totals,
    generatedAt: new Date().toISOString(),
  };
}

async function buildLedgerReport(
  options: ReportOptions,
  partyType: 'CUSTOMER' | 'SUPPLIER',
): Promise<ReportDefinition> {
  if (!options.partyId) {
    throw AppError.badRequest(
      partyType === 'CUSTOMER' ? 'Select a customer for the ledger' : 'Select a supplier for the ledger',
    );
  }

  // The ledger service owns the running-balance logic; this only reshapes it
  // into a flat report table.
  const { getCustomerLedger, getSupplierLedger } = await import('./ledger.service.js');
  const ledger =
    partyType === 'CUSTOMER'
      ? await getCustomerLedger({ partyId: options.partyId, from: options.from, to: options.to })
      : await getSupplierLedger({ partyId: options.partyId, from: options.from, to: options.to });

  const rows: ReportRow[] = ledger.entries.map((entry) => ({
    Date: entry.date.slice(0, 10),
    Type: entry.type,
    Reference: entry.reference,
    Description: entry.description,
    Debit: entry.debit,
    Credit: entry.credit,
    Balance: entry.balance,
  }));

  return {
    type: partyType === 'CUSTOMER' ? 'CUSTOMER_LEDGER' : 'SUPPLIER_LEDGER',
    title: `${REPORT_TITLES[partyType === 'CUSTOMER' ? 'CUSTOMER_LEDGER' : 'SUPPLIER_LEDGER']} - ${ledger.partyName}`,
    columns: ['Date', 'Type', 'Reference', 'Description', 'Debit', 'Credit', 'Balance'],
    rows,
    totals: {
      openingBalance: ledger.openingBalance,
      debit: ledger.totalDebit,
      credit: ledger.totalCredit,
      closingBalance: ledger.closingBalance,
    },
    generatedAt: new Date().toISOString(),
  };
}

function sum(rows: ReportRow[], column: string): number {
  return rows.reduce((total, row) => total + Number(row[column] ?? 0), 0);
}

/* -------------------------------------------------------------------------- */
/* Exporters                                                                  */
/* -------------------------------------------------------------------------- */

/** Renders a report as an Excel workbook buffer. */
export async function renderExcel(report: ReportDefinition): Promise<Buffer> {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(report.rows, { header: report.columns });

  // Column widths based on the header length, so the sheet stays readable.
  sheet['!cols'] = report.columns.map((column) => ({
    wch: Math.min(40, Math.max(12, column.length + 4)),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, report.title.slice(0, 30) || 'Report');

  // Append a totals row underneath the table, using the same column order.
  const totalsRow: ReportRow = {};
  for (const column of report.columns) {
    totalsRow[column] = '';
  }
  const firstColumn = report.columns[0];
  if (firstColumn) totalsRow[firstColumn] = 'TOTAL';
  for (const [key, value] of Object.entries(report.totals)) {
    const column = report.columns.find((candidate) => candidate.toLowerCase() === key.toLowerCase());
    if (column) totalsRow[column] = value;
  }
  const totalsValues = report.columns.map((column) => totalsRow[column] ?? '');
  XLSX.utils.sheet_add_aoa(sheet, [report.columns], { origin: -1 });
  XLSX.utils.sheet_add_aoa(sheet, [totalsValues], { origin: -1 });

  const output = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
  return Buffer.from(output as ArrayBuffer);
}

/**
 * Loads the PDF library.
 *
 * The normal build of PDFKit needs the package `fontkit` beside it. Some
 * installations cannot find that package, and then the PDF cannot be made.
 * The standalone build of PDFKit carries the font handling inside itself, so
 * it works without the extra package. The standalone build is used only when
 * the normal one cannot be loaded.
 */
async function loadPdfLibrary(): Promise<new (options?: Record<string, unknown>) => any> {
  try {
    const module = (await import('pdfkit')) as { default?: unknown };
    return (module.default ?? module) as new (options?: Record<string, unknown>) => any;
  } catch (error) {
    const standalone = loadStandalonePdfKit();
    if (!standalone) throw error;
    return standalone;
  }
}

/**
 * The standalone build of PDFKit, when it is there.
 *
 * The file sits next to the entry point of the package, so the folder of the
 * entry point gives the place to look.
 */
function loadStandalonePdfKit(): (new (options?: Record<string, unknown>) => any) | null {
  try {
    const require = createRequire(import.meta.url);
    const entry = require.resolve('pdfkit');
    const standalone = join(dirname(entry), 'pdfkit.standalone.js');
    if (!existsSync(standalone)) return null;
    const module = require(standalone) as { default?: unknown };
    return (module.default ?? module) as new (options?: Record<string, unknown>) => any;
  } catch {
    return null;
  }
}

/** Renders a report as a PDF document buffer. */
export async function renderPdf(report: ReportDefinition, shopName: string): Promise<Buffer> {
  const PDFDocument = await loadPdfLibrary();
  const document = new PDFDocument({ size: 'A4', margin: 40, layout: 'landscape' });

  const chunks: Buffer[] = [];
  document.on('data', (chunk: Buffer) => chunks.push(chunk));

  const done = new Promise<Buffer>((resolve) => {
    document.on('end', () => resolve(Buffer.concat(chunks)));
  });

  document.font('Helvetica-Bold').fontSize(16).text(shopName);
  document.font('Helvetica').fontSize(11).text(report.title, { continued: false });
  document
    .fontSize(8)
    .fillColor('#64748B')
    .text(`Generated ${new Date(report.generatedAt).toLocaleString()}`)
    .moveDown(0.8)
    .fillColor('#0F172A');

  // Header row
  const columns = report.columns;
  const pageWidth = document.page.width - document.page.margins.left - document.page.margins.right;
  const columnWidth = pageWidth / columns.length;

  let y = document.y;
  document.font('Helvetica-Bold').fontSize(8);
  columns.forEach((column, index) => {
    document.text(column, document.page.margins.left + index * columnWidth, y, {
      width: columnWidth - 4,
      lineBreak: false,
      ellipsis: true,
    });
  });
  y += 12;
  document.moveTo(document.page.margins.left, y - 2).lineTo(document.page.width - document.page.margins.right, y - 2).strokeColor('#CBD5E1').stroke();
  y += 4;

  // Rows
  document.font('Helvetica').fontSize(8);
  for (const row of report.rows) {
    if (y > document.page.height - 60) {
      document.addPage();
      y = document.page.margins.top;
    }
    columns.forEach((column, index) => {
      const value = row[column];
      document.text(formatCell(value), document.page.margins.left + index * columnWidth, y, {
        width: columnWidth - 4,
        lineBreak: false,
        ellipsis: true,
      });
    });
    y += 11;
  }

  // Totals
  if (y > document.page.height - 80) {
    document.addPage();
    y = document.page.margins.top;
  }
  y += 4;
  document.moveTo(document.page.margins.left, y).lineTo(document.page.width - document.page.margins.right, y).strokeColor('#CBD5E1').stroke();
  y += 6;
  document.font('Helvetica-Bold').fontSize(8);
  document.text('TOTALS', document.page.margins.left, y, { width: columnWidth - 4, lineBreak: false });
  columns.slice(1).forEach((column, index) => {
    const value = report.totals[column.toLowerCase()];
    if (value === undefined) return;
    document.text(String(value), document.page.margins.left + (index + 1) * columnWidth, y, {
      width: columnWidth - 4,
      lineBreak: false,
    });
  });

  document.end();
  return done;
}

function formatCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  return value;
}
