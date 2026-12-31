/**
 * Printable invoice.
 *
 * Rendered on screen and sent to the printer through the browser's print
 * dialog. The print stylesheet hides everything except the invoice itself.
 */
import { useQuery } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/Button';
import { ErrorState, EmptyState } from '@/components/ui/States';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Sale } from '@wholesale/types';
import { messageOfError } from '@/lib/errorMessage';

interface InvoicePrintProps {
  saleId: string | null;
  onClose: () => void;
}

export function InvoicePrint({ saleId, onClose }: InvoicePrintProps) {
  const { shop } = useAuth();

  const query = useQuery({
    queryKey: ['sale', saleId],
    queryFn: () => apiGetData<Sale>(`/sales/${saleId}`),
    enabled: Boolean(saleId),
  });

  const sale = query.data;

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto max-w-3xl px-4 print:max-w-none print:px-0">
        <div className="mb-4 flex items-center justify-between print:hidden">
          <Button
            variant="secondary"
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={() => window.print()}
          >
            Print invoice
          </Button>
          <Button variant="ghost" leftIcon={<X className="h-4 w-4" />} onClick={onClose}>
            Close
          </Button>
        </div>

        {query.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState message={messageOfError(query.error)} onRetry={() => void query.refetch()} />
        ) : !sale ? (
          <EmptyState title="Invoice not found" description="The invoice could not be loaded." />
        ) : (
          <div className="rounded-xl bg-white p-6 shadow-card print:rounded-none print:p-0 print:shadow-none">
            {/* Shop header */}
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h1 className="text-xl font-bold text-navy-900">{shop?.name ?? 'Wholesale Manager'}</h1>
                {shop ? (
                  <address className="mt-1 not-italic text-xs leading-relaxed text-slate-600">
                    {shop.address}
                    <br />
                    {shop.city}
                    {shop.province ? `, ${shop.province}` : ''}
                    <br />
                    Phone: {shop.phone}
                    {shop.secondaryPhone ? `, ${shop.secondaryPhone}` : ''}
                  </address>
                ) : null}
              </div>

              <div className="text-right">
                <p className="text-xs uppercase tracking-wide text-slate-500">Invoice</p>
                <p className="text-lg font-bold text-navy-900">{sale.invoiceNumber}</p>
                <p className="mt-1 text-xs text-slate-600">{formatDateTime(sale.createdAt)}</p>
              </div>
            </header>

            {/* Customer */}
            <section className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Billed to</p>
                <p className="mt-0.5 font-semibold text-navy-900">
                  {sale.customerName ?? 'Walk-in customer'}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs uppercase tracking-wide text-slate-500">Payment status</p>
                <p className="mt-0.5 font-semibold text-navy-900">{sale.paymentStatus}</p>
              </div>
            </section>

            {/* Items */}
            <table className="mt-5 w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Price</th>
                  <th className="py-2 text-right">Discount</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(sale.items ?? []).map((item) => (
                  <tr key={item.id}>
                    <td className="py-2">
                      <p className="font-medium text-navy-900">{item.productName}</p>
                      <p className="text-xs text-slate-500">{item.sku}</p>
                    </td>
                    <td className="py-2 text-right">{item.quantity}</td>
                    <td className="py-2 text-right">{formatCurrency(item.unitPrice, shop?.currency)}</td>
                    <td className="py-2 text-right">{formatCurrency(item.discount, shop?.currency)}</td>
                    <td className="py-2 text-right font-medium">
                      {formatCurrency(item.total, shop?.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <section className="mt-4 flex justify-end">
              <dl className="w-full max-w-xs space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Subtotal</dt>
                  <dd className="font-medium text-navy-900">
                    {formatCurrency(sale.subtotal, shop?.currency)}
                  </dd>
                </div>
                {sale.discount > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-slate-600">Discount</dt>
                    <dd className="font-medium text-navy-900">
                      {formatCurrency(sale.discount, shop?.currency)}
                    </dd>
                  </div>
                ) : null}
                {sale.taxAmount > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-slate-600">Tax</dt>
                    <dd className="font-medium text-navy-900">
                      {formatCurrency(sale.taxAmount, shop?.currency)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-slate-200 pt-1.5">
                  <dt className="font-semibold text-navy-900">Total</dt>
                  <dd className="text-base font-bold text-navy-900">
                    {formatCurrency(sale.total, shop?.currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Paid</dt>
                  <dd className="font-medium text-green-600">
                    {formatCurrency(sale.paidAmount, shop?.currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Balance due</dt>
                  <dd className="font-medium text-red-600">
                    {formatCurrency(sale.balance, shop?.currency)}
                  </dd>
                </div>
              </dl>
            </section>

            <footer className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
              Thank you for your business.
              {shop?.phone ? ` Please contact ${shop.phone} for any queries.` : ''}
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
