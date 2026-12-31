/**
 * Purchases page - lists purchase records received from suppliers.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, RotateCcw } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/data/DataListPage';
import { Badge, paymentStatusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PurchaseForm } from '@/components/forms/PurchaseForm';
import { ReturnForm } from '@/components/forms/ReturnForm';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Paginated, Purchase } from '@wholesale/types';

export function PurchasesPage() {
  const { shop } = useAuth();
  const [search, setSearch] = useState('');
  const [purchaseFormOpen, setPurchaseFormOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const query = useQuery({
    queryKey: ['purchases', search],
    queryFn: () =>
      apiGetData<Paginated<Purchase>>('/purchases', {
        page: 1,
        pageSize: 50,
        search: search || undefined,
      }),
  });

  const columns: Column<Purchase>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (purchase) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{purchase.referenceNumber}</p>
          <p className="truncate text-xs text-slate-500">{formatDateTime(purchase.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (purchase) => (
        <span className="text-slate-600">{purchase.supplierName ?? 'Unnamed'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Payment',
      render: (purchase) => (
        <Badge tone={paymentStatusTone(purchase.paymentStatus)}>{purchase.paymentStatus}</Badge>
      ),
    },
    {
      key: 'balance',
      header: 'Payable',
      render: (purchase) => (
        <span className={purchase.balance > 0 ? 'font-medium text-red-600' : 'text-slate-600'}>
          {formatCurrency(purchase.balance, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'total',
      header: 'Total',
      render: (purchase) => (
        <span className="font-medium text-navy-900">
          {formatCurrency(purchase.total, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (purchase) =>
        purchase.balance > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setPaymentOpen(true)}
          >
            Pay
          </Button>
        ) : null,
      className: 'text-right',
    },
  ];

  return (
    <>
      <DataListPage
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={() => void query.refetch()}
        emptyTitle="No purchases recorded"
        emptyDescription="Stock received from suppliers will be listed here."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by reference number"
        rowKey={(purchase) => purchase.id}
        toolbar={
          <div className="flex flex-wrap gap-2">
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setPurchaseFormOpen(true)}
            >
              New purchase
            </Button>
            <Button
              variant="secondary"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setReturnOpen(true)}
            >
              Purchase return
            </Button>
          </div>
        }
        mobileCard={(purchase) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-navy-900">
                {purchase.referenceNumber}
              </p>
              <p className="truncate text-xs text-slate-500">
                {purchase.supplierName ?? 'Unnamed'} · {formatDateTime(purchase.createdAt)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-navy-900">
                {formatCurrency(purchase.total, shop?.currency)}
              </p>
              <Badge tone={paymentStatusTone(purchase.paymentStatus)}>
                {purchase.paymentStatus}
              </Badge>
            </div>
          </div>
        )}
      />

      <PurchaseForm open={purchaseFormOpen} onClose={() => setPurchaseFormOpen(false)} />
      <ReturnForm open={returnOpen} onClose={() => setReturnOpen(false)} type="purchase" />
      <PaymentForm open={paymentOpen} onClose={() => setPaymentOpen(false)} initialDirection="PAY" />
    </>
  );
}
