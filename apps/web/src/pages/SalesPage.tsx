/**
 * Sales page - lists invoices recorded in the database.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Printer, RotateCcw } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/data/DataListPage';
import { Badge, paymentStatusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SaleForm } from '@/components/forms/SaleForm';
import { ReturnForm } from '@/components/forms/ReturnForm';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { InvoicePrint } from '@/components/forms/InvoicePrint';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Paginated, Sale } from '@wholesale/types';

export function SalesPage() {
  const { shop, user } = useAuth();
  const [search, setSearch] = useState('');
  const [saleFormOpen, setSaleFormOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['sales', search],
    queryFn: () =>
      apiGetData<Paginated<Sale>>('/sales', { page: 1, pageSize: 50, search: search || undefined }),
  });

  const canRecord = user !== null;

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
      render: (sale) => (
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
          {sale.balance > 0 && canRecord ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setPaymentOpen(true)}
            >
              Pay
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
        onRetry={() => void query.refetch()}
        emptyTitle="No sales recorded"
        emptyDescription="Invoices you record will be listed here with their payment status."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by invoice number"
        rowKey={(sale) => sale.id}
        toolbar={
          <div className="flex flex-wrap gap-2">
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSaleFormOpen(true)}>
              New sale
            </Button>
            <Button
              variant="secondary"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setReturnOpen(true)}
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
      <ReturnForm open={returnOpen} onClose={() => setReturnOpen(false)} type="sale" />
      <PaymentForm
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        initialDirection="RECEIVE"
      />
    </>
  );
}
