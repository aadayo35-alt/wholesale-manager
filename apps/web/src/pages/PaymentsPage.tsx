/**
 * Payments page.
 *
 * Lists the money received from customers and the money paid to suppliers.
 *
 * A payment that is not applied to an invoice is an advance on the account. It
 * can be applied later, and a payment can be undone - the money is given back
 * and the invoices open again, but the payment itself stays in the book.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw, Undo2 } from 'lucide-react';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { AllocationForm } from '@/components/forms/AllocationForm';
import { Modal } from '@/components/ui/Modal';
import { Field, FormErrorBanner, TextArea } from '@/components/ui/Form';
import { formatCurrency, formatDateTime } from '@/lib/format';
import type { Paginated, Payment } from '@wholesale/types';

export function PaymentsPage() {
  const { shop } = useAuth();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [direction, setDirection] = useState<'RECEIVE' | 'PAY'>('RECEIVE');
  const [allocationTarget, setAllocationTarget] = useState<Payment | null>(null);
  const [reverseTarget, setReverseTarget] = useState<Payment | null>(null);

  const canReverse = user?.role === 'OWNER' || user?.role === 'MANAGER';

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
      key: 'applied',
      header: 'Applied',
      render: (payment) => {
        if (payment.reversedAt) {
          return <Badge tone="danger">Reversed</Badge>;
        }
        if (payment.unallocatedAmount > 0) {
          return (
            <div className="min-w-0">
              <p className="truncate text-xs text-slate-500">
                {formatCurrency(payment.allocatedAmount, shop?.currency)} of{' '}
                {formatCurrency(payment.amount, shop?.currency)}
              </p>
              <p className="truncate text-xs font-medium text-amber-600">
                {formatCurrency(payment.unallocatedAmount, shop?.currency)} advance
              </p>
            </div>
          );
        }
        return (
          <span className="text-xs text-slate-500">
            {formatCurrency(payment.allocatedAmount, shop?.currency)} applied
          </span>
        );
      },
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
    {
      key: 'actions',
      header: '',
      render: (payment) => (
        <div className="flex justify-end gap-1">
          {!payment.reversedAt && payment.unallocatedAmount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Undo2 className="h-3.5 w-3.5" />}
              onClick={() => setAllocationTarget(payment)}
              id={`payment-apply-${payment.id}`}
            >
              Apply
            </Button>
          ) : null}
          {canReverse && !payment.reversedAt ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => setReverseTarget(payment)}
              id={`payment-reverse-${payment.id}`}
            >
              Reverse
            </Button>
          ) : null}
        </div>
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
              {!payment.reversedAt && payment.unallocatedAmount > 0 ? (
                <p className="truncate text-xs font-medium text-amber-600">
                  {formatCurrency(payment.unallocatedAmount, shop?.currency)} advance
                </p>
              ) : null}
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

      <AllocationForm
        open={allocationTarget !== null}
        onClose={() => setAllocationTarget(null)}
        payment={allocationTarget}
      />

      <ReversePaymentForm
        open={reverseTarget !== null}
        onClose={() => setReverseTarget(null)}
        payment={reverseTarget}
      />
    </div>
  );
}

/**
 * Confirms the reversal of a payment.
 *
 * Nothing is deleted: the payment stays in the book, only the money it
 * settled is given back, so the invoices it paid for open again.
 */
function ReversePaymentForm({
  open,
  onClose,
  payment,
}: {
  open: boolean;
  onClose: () => void;
  payment: Payment | null;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      return apiSendData(`/payments/${payment!.id}`, 'DELETE', {
        reason: reason.trim() || null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setReason('');
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
      } else {
        setError('The payment could not be reversed.');
      }
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reverse the payment"
      description={
        payment
          ? `${payment.number} stays in the book, but the money it settled is given back.`
          : undefined
      }
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
            loading={mutation.isPending}
            id="reverse-payment-confirm"
          >
            Reverse payment
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <Field
        label="Reason"
        htmlFor="reverse-payment-reason"
        hint="The reason is kept with the reversed payment."
      >
        <TextArea
          id="reverse-payment-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Optional reason"
        />
      </Field>
    </Modal>
  );
}
