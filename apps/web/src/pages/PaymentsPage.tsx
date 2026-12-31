/**
 * Payments page.
 *
 * Lists the money received from customers and the money paid to suppliers.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Paginated, Payment } from '@wholesale/types';

export function PaymentsPage() {
  const { shop } = useAuth();
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [direction, setDirection] = useState<'RECEIVE' | 'PAY'>('RECEIVE');

  const query = useQuery({
    queryKey: ['payments', search],
    queryFn: () =>
      apiGetData<Paginated<Payment>>('/payments', {
        page: 1,
        pageSize: 100,
        search: search || undefined,
      }),
  });

  const columns: Column<Payment>[] = [
    {
      key: 'number',
      header: 'Payment',
      render: (payment) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{payment.number}</p>
          <p className="truncate text-xs text-slate-500">{formatDateTime(payment.paidAt)}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (payment) => (
        <Badge tone={payment.direction === 'RECEIVE' ? 'success' : 'info'}>
          {payment.direction === 'RECEIVE' ? 'Received' : 'Paid'}
        </Badge>
      ),
    },
    {
      key: 'party',
      header: 'Party',
      render: (payment) => (
        <div className="min-w-0">
          <p className="truncate text-slate-700">
            {payment.customerName ?? payment.supplierName ?? '-'}
          </p>
          <p className="truncate text-xs text-slate-500">
            {payment.invoiceNumber ?? payment.purchaseReference ?? 'No invoice'}
          </p>
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (payment) => (
        <span className="text-slate-600">{payment.method.replace('_', ' ')}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (payment) => (
        <span className="font-semibold text-navy-900">
          {formatCurrency(payment.amount, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
  ];

  return (
    <div className="space-y-4">
      <DataListPage
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No payments recorded"
        emptyDescription="Customer receipts and supplier payments appear here."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by number, reference or party"
        rowKey={(payment) => payment.id}
        toolbar={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setDirection('RECEIVE');
                setFormOpen(true);
              }}
            >
              Received
            </Button>
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setDirection('PAY');
                setFormOpen(true);
              }}
            >
              Paid
            </Button>
          </div>
        }
        mobileCard={(payment) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-navy-900">{payment.number}</p>
              <p className="truncate text-xs text-slate-500">
                {payment.customerName ?? payment.supplierName ?? '-'} ·{' '}
                {formatDateTime(payment.paidAt)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-navy-900">
                {formatCurrency(payment.amount, shop?.currency)}
              </p>
              <Badge tone={payment.direction === 'RECEIVE' ? 'success' : 'info'}>
                {payment.direction === 'RECEIVE' ? 'Received' : 'Paid'}
              </Badge>
            </div>
          </div>
        )}
      />

      <PaymentForm open={formOpen} onClose={() => setFormOpen(false)} initialDirection={direction} />
    </div>
  );
}
