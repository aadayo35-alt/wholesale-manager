/**
 * Allocation form - spreads a payment that was received earlier over the
 * invoices it settles now.
 *
 * A payment that is not applied to anything stays as an advance on the
 * account. This form takes that advance and applies it to the invoices that
 * still have money owed on them.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, TextInput } from '@/components/ui/Form';
import { formatCurrency } from '@/lib/format';
import type { OpenInvoice, Payment } from '@wholesale/types';

interface AllocationFormProps {
  open: boolean;
  onClose: () => void;
  /** The payment whose free money is being applied. */
  payment: Payment | null;
}

interface Row {
  invoice: OpenInvoice;
  selected: boolean;
  amount: string;
}

export function AllocationForm({ open, onClose, payment }: AllocationFormProps) {
  const queryClient = useQueryClient();
  const { shop } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  const direction = payment?.direction ?? 'RECEIVE';

  const invoicesQuery = useQuery({
    queryKey: ['open-invoices', direction, payment?.customerId ?? '', payment?.supplierId ?? ''],
    queryFn: () =>
      apiGetData<OpenInvoice[]>('/payments/open-invoices', {
        direction,
        customerId: payment?.customerId ?? undefined,
        supplierId: payment?.supplierId ?? undefined,
        limit: 100,
      }),
    enabled: open && Boolean(payment),
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    setRows([]);
  }, [open, payment?.id]);

  // The invoices are shown as they arrive, and the amounts of the invoices that
  // were already paid for are left alone.
  useEffect(() => {
    const invoices = invoicesQuery.data ?? [];
    if (invoices.length === 0) return;
    setRows((current) =>
      invoices.map((invoice) => {
        const existing = current.find((row) => row.invoice.id === invoice.id);
        if (existing) {
          return { ...existing, invoice };
        }
        return { invoice, selected: false, amount: String(invoice.balance) };
      }),
    );
  }, [invoicesQuery.data]);

  const free = payment ? payment.amount - payment.allocatedAmount : 0;

  const allocated = useMemo(
    () =>
      rows
        .filter((row) => row.selected)
        .reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
    [rows],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const allocations = rows
        .filter((row) => row.selected && (Number(row.amount) || 0) > 0)
        .map((row) =>
          payment && direction === 'RECEIVE'
            ? { saleId: row.invoice.id, amount: Number(row.amount) }
            : { purchaseId: row.invoice.id, amount: Number(row.amount) },
        );

      return apiSendData<Payment>(`/payments/${payment!.id}/allocate`, 'POST', { allocations });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['open-invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
      } else {
        setError('The money could not be applied to the invoices.');
      }
    },
  });

  const toggle = (invoiceId: string): void => {
    setRows((current) =>
      current.map((row) =>
        row.invoice.id === invoiceId
          ? { ...row, selected: !row.selected, amount: row.selected ? '' : String(row.invoice.balance) }
          : row,
      ),
    );
  };

  const setAmount = (invoiceId: string, value: string): void => {
    setRows((current) =>
      current.map((row) => (row.invoice.id === invoiceId ? { ...row, amount: value } : row)),
    );
  };

  const tooMuch = allocated - free > 0.001;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Apply the money to invoices"
      description={
        payment
          ? `${payment.number} has ${formatCurrency(free, shop?.currency)} that is not applied to anything yet.`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
            loading={mutation.isPending}
            disabled={allocated <= 0 || tooMuch}
          >
            Apply money
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      {tooMuch ? (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          Only {formatCurrency(free, shop?.currency)} of this payment is still free to be applied.
        </p>
      ) : null}

      {invoicesQuery.isLoading ? (
        <p className="text-sm text-slate-500">Loading the open invoices...</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">
          There is no open invoice for this party, so this payment stays an advance on the account.
        </p>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <div
              key={row.invoice.id}
              className="rounded-xl border border-slate-200 p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-navy-900">{row.invoice.reference}</p>
                  <p className="truncate text-xs text-slate-500">
                    {row.invoice.partyName ?? '-'} ·{' '}
                    {formatCurrency(row.invoice.balance, shop?.currency)} due
                  </p>
                </div>
                <Button
                  variant={row.selected ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => toggle(row.invoice.id)}
                >
                  {row.selected ? 'Remove' : 'Settle'}
                </Button>
              </div>

              {row.selected ? (
                <div className="mt-3">
                  <Field
                    label="Amount to apply"
                    htmlFor={`allocation-amount-${row.invoice.id}`}
                    hint={`At most ${formatCurrency(row.invoice.balance, shop?.currency)}`}
                  >
                    <TextInput
                      id={`allocation-amount-${row.invoice.id}`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={row.amount}
                      onChange={(event) => setAmount(row.invoice.id, event.target.value)}
                    />
                  </Field>
                </div>
              ) : null}
            </div>
          ))}

          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-sm">
            <span className="text-slate-600">Applied in total</span>
            <span className="font-semibold text-navy-900">
              {formatCurrency(allocated, shop?.currency)}
            </span>
          </div>
        </div>
      )}
    </Modal>
  );
}
