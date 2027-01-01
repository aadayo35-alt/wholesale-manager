/**
 * Payment form - records money received from a customer or paid to a supplier.
 *
 * The money can be spread over several invoices at once. Whatever is not
 * applied to an invoice stays as an advance on the account.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAYMENT_METHODS } from '@wholesale/constants';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, SelectInput, TextArea, TextInput } from '@/components/ui/Form';
import { formatCurrency } from '@/lib/format';
import type { Customer, OpenInvoice, Payment, Supplier } from '@wholesale/types';

interface PaymentFormProps {
  open: boolean;
  onClose: () => void;
  initialDirection?: 'RECEIVE' | 'PAY';
  /** Pre-select an invoice to settle. */
  initialSaleId?: string | null;
  initialPurchaseId?: string | null;
}

/** One invoice that a part of the money settles. */
interface Row {
  invoice: OpenInvoice;
  selected: boolean;
  amount: string;
}

export function PaymentForm({
  open,
  onClose,
  initialDirection = 'RECEIVE',
  initialSaleId,
  initialPurchaseId,
}: PaymentFormProps) {
  const queryClient = useQueryClient();
  const { shop } = useAuth();

  const [direction, setDirection] = useState<'RECEIVE' | 'PAY'>(initialDirection);
  const [customerId, setCustomerId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [rows, setRows] = useState<Row[]>([]);

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiGetData<Customer[]>('/customers'),
    enabled: open,
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiGetData<Supplier[]>('/suppliers'),
    enabled: open,
  });

  // Only the invoices that still have money owed on them are offered, so a
  // payment cannot be applied twice by mistake.
  const openInvoicesQuery = useQuery({
    queryKey: ['open-invoices', direction, customerId, supplierId],
    queryFn: () =>
      apiGetData<OpenInvoice[]>('/payments/open-invoices', {
        direction,
        customerId: direction === 'RECEIVE' ? customerId || undefined : undefined,
        supplierId: direction === 'PAY' ? supplierId || undefined : undefined,
        limit: 100,
      }),
    enabled: open && Boolean(direction === 'RECEIVE' ? customerId : supplierId),
  });

  // When the form is opened from an invoice, the party of that invoice is
  // filled in, so only the amount is left to enter.
  const preselectedQuery = useQuery({
    queryKey: ['payment-preselect', initialSaleId ?? '', initialPurchaseId ?? ''],
    queryFn: async () => {
      if (initialSaleId) {
        const sale = await apiGetData<{ customerId: string | null }>(`/sales/${initialSaleId}`);
        return { customerId: sale.customerId ?? '', supplierId: '' };
      }
      const purchase = await apiGetData<{ supplierId: string | null }>(
        `/purchases/${initialPurchaseId}`,
      );
      return { customerId: '', supplierId: purchase.supplierId ?? '' };
    },
    enabled: open && Boolean(initialSaleId || initialPurchaseId),
  });

  useEffect(() => {
    if (!open) return;
    setDirection(initialDirection);
    setCustomerId(preselectedQuery.data?.customerId ?? '');
    setSupplierId(preselectedQuery.data?.supplierId ?? '');
    setAmount('');
    setMethod('CASH');
    setReference('');
    setNotes('');
    setError(null);
    setFieldErrors({});
    setRows([]);
  }, [open, initialDirection, initialSaleId, initialPurchaseId, preselectedQuery.data]);

  // The invoices are shown as they arrive. An invoice that was opened from the
  // sale or purchase list is selected right away.
  useEffect(() => {
    const invoices = openInvoicesQuery.data ?? [];
    if (invoices.length === 0) {
      setRows([]);
      return;
    }
    setRows((current) =>
      invoices.map((invoice) => {
        const existing = current.find((row) => row.invoice.id === invoice.id);
        if (existing) return { ...existing, invoice };
        const preselected =
          invoice.id === initialSaleId || invoice.id === initialPurchaseId;
        return {
          invoice,
          selected: preselected,
          amount: preselected ? String(invoice.balance) : String(invoice.balance),
        };
      }),
    );
  }, [openInvoicesQuery.data, initialSaleId, initialPurchaseId]);

  const allocated = useMemo(
    () =>
      rows
        .filter((row) => row.selected)
        .reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
    [rows],
  );

  // The amount of the invoice that was opened from the list is offered as the
  // amount of the payment.
  useEffect(() => {
    const preselected = rows.find(
      (row) => row.selected && (row.invoice.id === initialSaleId || row.invoice.id === initialPurchaseId),
    );
    if (preselected && !amount) setAmount(String(preselected.invoice.balance));
  }, [rows, initialSaleId, initialPurchaseId, amount]);

  const total = Number(amount) || 0;

  // The parts of a payment may never be more than the payment itself.
  const tooMuch = allocated - total > 0.001;

  const toggle = (invoiceId: string): void => {
    setRows((current) =>
      current.map((row) =>
        row.invoice.id === invoiceId ? { ...row, selected: !row.selected } : row,
      ),
    );
  };

  const setRowAmount = (invoiceId: string, value: string): void => {
    setRows((current) =>
      current.map((row) => (row.invoice.id === invoiceId ? { ...row, amount: value } : row)),
    );
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const allocations = rows
        .filter((row) => row.selected && (Number(row.amount) || 0) > 0)
        .map((row) =>
          direction === 'RECEIVE'
            ? { saleId: row.invoice.id, amount: Number(row.amount) }
            : { purchaseId: row.invoice.id, amount: Number(row.amount) },
        );

      const body = {
        direction,
        amount: total,
        method,
        customerId: direction === 'RECEIVE' ? customerId || null : null,
        supplierId: direction === 'PAY' ? supplierId || null : null,
        ...(allocations.length > 0 ? { allocations } : {}),
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      };
      return apiSendData<Payment>('/payments', 'POST', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['open-invoices'] });
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError('The payment could not be recorded.');
      }
    },
  });

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a payment"
      description="Money received from a customer, or money paid to a supplier."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={total <= 0 || tooMuch}
          >
            Save payment
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="space-y-4">
        <Field label="Payment type" htmlFor="payment-direction" required>
          <SelectInput
            id="payment-direction"
            value={direction}
            onChange={(event) => {
              const next = event.target.value as 'RECEIVE' | 'PAY';
              setDirection(next);
              setCustomerId('');
              setSupplierId('');
              setAmount('');
              setRows([]);
            }}
          >
            <option value="RECEIVE">Received from customer</option>
            <option value="PAY">Paid to supplier</option>
          </SelectInput>
        </Field>

        {direction === 'RECEIVE' ? (
          <Field label="Customer" htmlFor="payment-customer" required error={errorFor('customerId')}>
            <SelectInput
              id="payment-customer"
              value={customerId}
              onChange={(event) => {
                setCustomerId(event.target.value);
                setRows([]);
              }}
            >
              <option value="">Select a customer</option>
              {(customersQuery.data ?? [])
                .filter((customer) => customer.isActive)
                .map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} - {customer.code}
                  </option>
                ))}
            </SelectInput>
          </Field>
        ) : (
          <Field label="Supplier" htmlFor="payment-supplier" required error={errorFor('supplierId')}>
            <SelectInput
              id="payment-supplier"
              value={supplierId}
              onChange={(event) => {
                setSupplierId(event.target.value);
                setRows([]);
              }}
            >
              <option value="">Select a supplier</option>
              {(suppliersQuery.data ?? [])
                .filter((supplier) => supplier.isActive)
                .map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name} - {supplier.code}
                  </option>
                ))}
            </SelectInput>
          </Field>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Amount"
            htmlFor="payment-amount"
            required
            error={errorFor('amount')}
            hint={
              allocated > 0
                ? `Applied to invoices: ${formatCurrency(allocated, shop?.currency)}`
                : 'Nothing is applied to an invoice yet, so this is an advance on the account.'
            }
          >
            <TextInput
              id="payment-amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              error={Boolean(errorFor('amount'))}
            />
          </Field>

          <Field label="Method" htmlFor="payment-method">
            <SelectInput
              id="payment-method"
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {PAYMENT_METHODS.map((option) => (
                <option key={option} value={option}>
                  {option.replace('_', ' ')}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        {tooMuch ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            The money applied to the invoices is more than the payment itself.
          </p>
        ) : null}

        {direction === 'RECEIVE' ? (
          <Field label="Invoices to settle" htmlFor="payment-sale" hint="Optional for advance payments.">
            <SelectInput
              id="payment-sale"
              value=""
              onChange={(event) => {
                const invoiceId = event.target.value;
                if (invoiceId) toggle(invoiceId);
              }}
            >
              <option value="">Add an invoice to settle</option>
              {rows.map((row) => (
                <option key={row.invoice.id} value={row.invoice.id}>
                  {row.invoice.reference} - {row.invoice.partyName ?? 'Walk-in'} -{' '}
                  {formatCurrency(row.invoice.balance, shop?.currency)} due
                </option>
              ))}
            </SelectInput>
          </Field>
        ) : (
          <Field
            label="Purchases to settle"
            htmlFor="payment-purchase"
            hint="Optional for advance payments."
          >
            <SelectInput
              id="payment-purchase"
              value=""
              onChange={(event) => {
                const invoiceId = event.target.value;
                if (invoiceId) toggle(invoiceId);
              }}
            >
              <option value="">Add a purchase to settle</option>
              {rows.map((row) => (
                <option key={row.invoice.id} value={row.invoice.id}>
                  {row.invoice.reference} - {row.invoice.partyName ?? 'Unnamed'} -{' '}
                  {formatCurrency(row.invoice.balance, shop?.currency)} due
                </option>
              ))}
            </SelectInput>
          </Field>
        )}

        {rows.filter((row) => row.selected).length > 0 ? (
          <div className="space-y-3">
            {rows
              .filter((row) => row.selected)
              .map((row) => (
                <div key={row.invoice.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-navy-900">
                        {row.invoice.reference}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {formatCurrency(row.invoice.balance, shop?.currency)} due
                      </p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => toggle(row.invoice.id)}>
                      Remove
                    </Button>
                  </div>
                  <div className="mt-3">
                    <Field label="Amount to apply" htmlFor={`payment-apply-${row.invoice.id}`}>
                      <TextInput
                        id={`payment-apply-${row.invoice.id}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={row.amount}
                        onChange={(event) => setRowAmount(row.invoice.id, event.target.value)}
                      />
                    </Field>
                  </div>
                </div>
              ))}
          </div>
        ) : null}

        <Field label="Reference" htmlFor="payment-reference" hint="Cheque number, transaction ID, etc.">
          <TextInput
            id="payment-reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder="Optional"
          />
        </Field>

        <Field label="Notes" htmlFor="payment-notes">
          <TextArea
            id="payment-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional notes"
          />
        </Field>
      </div>
    </Modal>
  );
}
