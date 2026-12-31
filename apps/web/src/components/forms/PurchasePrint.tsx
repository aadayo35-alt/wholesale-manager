/**
 * Printable purchase bill.
 *
 * Shows what was received from the supplier: the items, the cost that was
 * paid for them and the amount that is still owed. The print stylesheet hides
 * everything except the bill itself.
 */
import { useQuery } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/Button';
import { ErrorState, EmptyState } from '@/components/ui/States';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Purchase } from '@wholesale/types';
import { messageOfError } from '@/lib/errorMessage';

interface PurchasePrintProps {
  purchaseId: string | null;
  onClose: () => void;
}

export function PurchasePrint({ purchaseId, onClose }: PurchasePrintProps) {
  const { shop } = useAuth();

  const query = useQuery({
    queryKey: ['purchase', purchaseId],
    queryFn: () => apiGetData<Purchase>(`/purchases/${purchaseId}`),
    enabled: Boolean(purchaseId),
  });

  const purchase = query.data;

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto max-w-3xl px-4 print:max-w-none print:px-0">
        <div className="mb-4 flex items-center justify-between print:hidden">
          <Button
            variant="secondary"
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={() => window.print()}
          >
            Print bill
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
        ) : !purchase ? (
          <EmptyState title="Purchase not found" description="The purchase could not be loaded." />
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
                <p className="text-xs uppercase tracking-wide text-slate-500">Purchase bill</p>
                <p className="text-lg font-bold text-navy-900">{purchase.referenceNumber}</p>
                <p className="mt-1 text-xs text-slate-600">{formatDateTime(purchase.createdAt)}</p>
              </div>
            </header>

            {/* Supplier */}
            <section className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">Received from</p>
                <p className="mt-0.5 font-semibold text-navy-900">
                  {purchase.supplierName ?? 'Unnamed supplier'}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs uppercase tracking-wide text-slate-500">Payment status</p>
                <p className="mt-0.5 font-semibold text-navy-900">{purchase.paymentStatus}</p>
              </div>
            </section>

            {/* Items */}
            <table className="mt-5 w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Cost</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(purchase.items ?? []).map((item) => (
                  <tr key={item.id}>
                    <td className="py-2">
                      <p className="font-medium text-navy-900">{item.productName}</p>
                      <p className="text-xs text-slate-500">{item.sku}</p>
                    </td>
                    <td className="py-2 text-right">{item.quantity}</td>
                    <td className="py-2 text-right">
                      {formatCurrency(item.unitCost, shop?.currency)}
                    </td>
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
                    {formatCurrency(purchase.subtotal, shop?.currency)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5">
                  <dt className="font-semibold text-navy-900">Total</dt>
                  <dd className="text-base font-bold text-navy-900">
                    {formatCurrency(purchase.total, shop?.currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Paid</dt>
                  <dd className="font-medium text-green-600">
                    {formatCurrency(purchase.paidAmount, shop?.currency)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Balance due</dt>
                  <dd className="font-medium text-red-600">
                    {formatCurrency(purchase.balance, shop?.currency)}
                  </dd>
                </div>
              </dl>
            </section>

            <footer className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
              Goods received from the supplier on the date shown above.
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
