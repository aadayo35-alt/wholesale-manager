/**
 * Sales page - lists invoices recorded in the database.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Plus, Printer, RotateCcw } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Badge, paymentStatusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SaleForm } from '@/components/forms/SaleForm';
import { ReturnForm } from '@/components/forms/ReturnForm';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { InvoicePrint } from '@/components/forms/InvoicePrint';
import { CancelDocumentForm } from '@/components/forms/CancelDocumentForm';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Paginated, Sale } from '@wholesale/types';

const PAGE_SIZE = 25;

export function SalesPage() {
  const { shop, user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [saleFormOpen, setSaleFormOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnSaleId, setReturnSaleId] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentSaleId, setPaymentSaleId] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ id: string; reference: string } | null>(null);

  const query = useQuery({
    queryKey: ['sales', search, page],
    queryFn: () =>
      apiGetData<Paginated<Sale>>('/sales', { page, pageSize: PAGE_SIZE, search: search || undefined }),
  });

  // A new search always starts at the first page, otherwise the shop would
  // stay on an empty page of the old result.
  useEffect(() => {
    setPage(1);
  }, [search]);

  const canRecord = user !== null;
  // Cancelling is a bigger step than recording, so it is kept for the people
  // who own the shop. The server checks this again.
  const canCancel = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const openPayment = (saleId: string): void => {
    setPaymentSaleId(saleId);
    setPaymentOpen(true);
  };

  const openReturn = (saleId: string | null): void => {
    setReturnSaleId(saleId);
    setReturnOpen(true);
  };

  const columns: Column<Sale>[] = [
    {
      key: 'invoice',
      header: 'Invoice',
      render: (sale) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{sale.invoiceNumber}</p>
          <p className="truncate text-xs text-slate-500">{formatDateTime(sale.createdAt)}</p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (sale) => <span className="text-slate-600">{sale.customerName ?? 'Walk-in'}</span>,
    },
    {
      key: 'status',
      header: 'Payment',
      render: (sale) =>
        sale.cancelledAt ? (
          <Badge tone="danger">Cancelled</Badge>
        ) : (
          <Badge tone={paymentStatusTone(sale.paymentStatus)}>{sale.paymentStatus}</Badge>
        ),
    },
    {
      key: 'balance',
      header: 'Balance',
      render: (sale) => (
        <span className={sale.balance > 0 ? 'font-medium text-red-600' : 'text-slate-600'}>
          {formatCurrency(sale.balance, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'total',
      header: 'Total',
      render: (sale) => (
        <span className="font-medium text-navy-900">{formatCurrency(sale.total, shop?.currency)}</span>
      ),
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (sale) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Printer className="h-3.5 w-3.5" />}
            onClick={() => setInvoiceId(sale.id)}
          >
            Invoice
          </Button>
          {sale.balance > 0 && canRecord && !sale.cancelledAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => openPayment(sale.id)}
            >
              Pay
            </Button>
          ) : null}
          {canRecord && !sale.cancelledAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => openReturn(sale.id)}
            >
              Return
            </Button>
          ) : null}
          {canCancel && !sale.cancelledAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Ban className="h-3.5 w-3.5" />}
              onClick={() => setCancelTarget({ id: sale.id, reference: sale.invoiceNumber })}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      ),
      className: 'text-right',
    },
  ];

  if (invoiceId) {
    return <InvoicePrint saleId={invoiceId} onClose={() => setInvoiceId(null)} />;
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
        emptyTitle="No sales recorded"
        emptyDescription="Invoices you record will be listed here with their payment status."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by invoice number or customer"
        rowKey={(sale) => sale.id}
        page={page}
        pageSize={PAGE_SIZE}
        totalPages={query.data?.totalPages}
        total={query.data?.total}
        onPageChange={setPage}
        toolbar={
          <div className="flex flex-wrap gap-2">
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSaleFormOpen(true)}>
              New sale
            </Button>
            <Button
              variant="secondary"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => openReturn(null)}
            >
              Sale return
            </Button>
          </div>
        }
        mobileCard={(sale) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-navy-900">{sale.invoiceNumber}</p>
              <p className="truncate text-xs text-slate-500">
                {sale.customerName ?? 'Walk-in'} · {formatDateTime(sale.createdAt)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-navy-900">
                {formatCurrency(sale.total, shop?.currency)}
              </p>
              <Badge tone={paymentStatusTone(sale.paymentStatus)}>{sale.paymentStatus}</Badge>
            </div>
          </div>
        )}
      />

      <SaleForm open={saleFormOpen} onClose={() => setSaleFormOpen(false)} />
      <ReturnForm
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        type="sale"
        initialSaleId={returnSaleId}
      />
      <PaymentForm
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        initialDirection="RECEIVE"
        initialSaleId={paymentSaleId}
      />
      <CancelDocumentForm
        kind="sale"
        documentId={cancelTarget?.id ?? ''}
        referenceNumber={cancelTarget?.reference ?? ''}
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
      />
    </>
  );
}
