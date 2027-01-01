/**
 * Purchases page - lists purchase records received from suppliers.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Plus, Printer, RotateCcw } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Badge, paymentStatusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PurchaseForm } from '@/components/forms/PurchaseForm';
import { ReturnForm } from '@/components/forms/ReturnForm';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { PurchasePrint } from '@/components/forms/PurchasePrint';
import { CancelDocumentForm } from '@/components/forms/CancelDocumentForm';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Paginated, Purchase } from '@wholesale/types';

const PAGE_SIZE = 25;

export function PurchasesPage() {
  const { shop, user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [purchaseFormOpen, setPurchaseFormOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnPurchaseId, setReturnPurchaseId] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentPurchaseId, setPaymentPurchaseId] = useState<string | null>(null);
  const [billId, setBillId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ id: string; reference: string } | null>(null);

  const query = useQuery({
    queryKey: ['purchases', search, page],
    queryFn: () =>
      apiGetData<Paginated<Purchase>>('/purchases', {
        page,
        pageSize: PAGE_SIZE,
        search: search || undefined,
      }),
  });

  // A new search always starts at the first page.
  useEffect(() => {
    setPage(1);
  }, [search]);

  const canRecord = user !== null;
  // Cancelling is a bigger step than recording, so it is kept for the people
  // who own the shop. The server checks this again.
  const canCancel = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const openPayment = (purchaseId: string): void => {
    setPaymentPurchaseId(purchaseId);
    setPaymentOpen(true);
  };

  const openReturn = (purchaseId: string | null): void => {
    setReturnPurchaseId(purchaseId);
    setReturnOpen(true);
  };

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
      render: (purchase) =>
        purchase.cancelledAt ? (
          <Badge tone="danger">Cancelled</Badge>
        ) : (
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
      render: (purchase) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Printer className="h-3.5 w-3.5" />}
            onClick={() => setBillId(purchase.id)}
          >
            Bill
          </Button>
          {purchase.balance > 0 && canRecord && !purchase.cancelledAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => openPayment(purchase.id)}
            >
              Pay
            </Button>
          ) : null}
          {canRecord && !purchase.cancelledAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => openReturn(purchase.id)}
            >
              Return
            </Button>
          ) : null}
          {canCancel && !purchase.cancelledAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Ban className="h-3.5 w-3.5" />}
              onClick={() => setCancelTarget({ id: purchase.id, reference: purchase.referenceNumber })}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      ),
      className: 'text-right',
    },
  ];

  if (billId) {
    return <PurchasePrint purchaseId={billId} onClose={() => setBillId(null)} />;
  }

  return (
    <>
      <DataListPage
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No purchases recorded"
        emptyDescription="Stock received from suppliers will be listed here."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by reference number or supplier"
        rowKey={(purchase) => purchase.id}
        page={page}
        pageSize={PAGE_SIZE}
        totalPages={query.data?.totalPages}
        total={query.data?.total}
        onPageChange={setPage}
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
              onClick={() => openReturn(null)}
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
      <ReturnForm
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        type="purchase"
        initialPurchaseId={returnPurchaseId}
      />
      <PaymentForm
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        initialDirection="PAY"
        initialPurchaseId={paymentPurchaseId}
      />
      <CancelDocumentForm
        kind="purchase"
        documentId={cancelTarget?.id ?? ''}
        referenceNumber={cancelTarget?.reference ?? ''}
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
      />
    </>
  );
}
