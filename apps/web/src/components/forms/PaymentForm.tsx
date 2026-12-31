/**
 * Payment form - records money received from a customer or paid to a supplier.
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
import type { Customer, Payment, Paginated, Purchase, Sale, Supplier } from '@wholesale/types';

interface PaymentFormProps {
  open: boolean;
  onClose: () => void;
  initialDirection?: 'RECEIVE' | 'PAY';
  /** Pre-select an invoice to settle. */
  initialSaleId?: string | null;
  initialPurchaseId?: string | null;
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
  const [saleId, setSaleId] = useState(initialSaleId ?? '');
  const [purchaseId, setPurchaseId] = useState(initialPurchaseId ?? '');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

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

  // Only unpaid invoices are offered, so a payment cannot be applied twice by
  // mistake.
  const salesQuery = useQuery({
    queryKey: ['sales', 'payment-form'],
    queryFn: () => apiGetData<Paginated<Sale>>('/sales', { page: 1, pageSize: 100 }),
    enabled: open && direction === 'RECEIVE',
  });

  const purchasesQuery = useQuery({
    queryKey: ['purchases', 'payment-form'],
    queryFn: () => apiGetData<Paginated<Purchase>>('/purchases', { page: 1, pageSize: 100 }),
    enabled: open && direction === 'PAY',
  });

  useEffect(() => {
    if (!open) return;
    setDirection(initialDirection);
    setCustomerId('');
    setSupplierId('');
    setSaleId(initialSaleId ?? '');
    setPurchaseId(initialPurchaseId ?? '');
    setAmount('');
    setMethod('CASH');
    setReference('');
    setNotes('');
    setError(null);
    setFieldErrors({});
  }, [open, initialDirection, initialSaleId, initialPurchaseId]);

  const selectedSale = useMemo(
    () => (salesQuery.data?.items ?? []).find((sale) => sale.id === saleId),
    [salesQuery.data, saleId],
  );

  const selectedPurchase = useMemo(
    () => (purchasesQuery.data?.items ?? []).find((purchase) => purchase.id === purchaseId),
    [purchasesQuery.data, purchaseId],
  );

  const outstanding = selectedSale?.balance ?? selectedPurchase?.balance ?? null;

  // Picking an invoice fills in the customer/supplier and the outstanding amount.
  useEffect(() => {
    if (selectedSale) {
      setCustomerId(selectedSale.customerId ?? '');
      if (!amount) setAmount(String(selectedSale.balance));
    }
    if (selectedPurchase) {
      setSupplierId(selectedPurchase.supplierId ?? '');
      if (!amount) setAmount(String(selectedPurchase.balance));
    }
  }, [selectedSale, selectedPurchase]);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        direction,
        amount: Number(amount) || 0,
        method,
        saleId: direction === 'RECEIVE' ? saleId || null : null,
        purchaseId: direction === 'PAY' ? purchaseId || null : null,
        customerId: direction === 'RECEIVE' ? customerId || null : null,
        supplierId: direction === 'PAY' ? supplierId || null : null,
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
            disabled={(Number(amount) || 0) <= 0}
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
              setSaleId('');
              setPurchaseId('');
              setCustomerId('');
              setSupplierId('');
              setAmount('');
            }}
          >
            <option value="RECEIVE">Received from customer</option>
            <option value="PAY">Paid to supplier</option>
          </SelectInput>
        </Field>

        {direction === 'RECEIVE' ? (
          <>
            <Field label="Invoice to settle" htmlFor="payment-sale" hint="Optional for advance payments.">
              <SelectInput
                id="payment-sale"
                value={saleId}
                onChange={(event) => setSaleId(event.target.value)}
              >
                <option value="">No specific invoice</option>
                {(salesQuery.data?.items ?? [])
                  .filter((sale) => sale.balance > 0)
                  .map((sale) => (
                    <option key={sale.id} value={sale.id}>
                      {sale.invoiceNumber} - {sale.customerName ?? 'Walk-in'} -{' '}
                      {formatCurrency(sale.balance, shop?.currency)} due
                    </option>
                  ))}
              </SelectInput>
            </Field>

            <Field label="Customer" htmlFor="payment-customer" required error={errorFor('customerId')}>
              <SelectInput
                id="payment-customer"
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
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
          </>
        ) : (
          <>
            <Field label="Purchase to settle" htmlFor="payment-purchase" hint="Optional for advance payments.">
              <SelectInput
                id="payment-purchase"
                value={purchaseId}
                onChange={(event) => setPurchaseId(event.target.value)}
              >
                <option value="">No specific purchase</option>
                {(purchasesQuery.data?.items ?? [])
                  .filter((purchase) => purchase.balance > 0)
                  .map((purchase) => (
                    <option key={purchase.id} value={purchase.id}>
                      {purchase.referenceNumber} - {purchase.supplierName ?? 'Unnamed'} -{' '}
                      {formatCurrency(purchase.balance, shop?.currency)} due
                    </option>
                  ))}
              </SelectInput>
            </Field>

            <Field label="Supplier" htmlFor="payment-supplier" required error={errorFor('supplierId')}>
              <SelectInput
                id="payment-supplier"
                value={supplierId}
                onChange={(event) => setSupplierId(event.target.value)}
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
          </>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Amount"
            htmlFor="payment-amount"
            required
            error={errorFor('amount')}
            hint={outstanding !== null ? `Outstanding: ${formatCurrency(outstanding, shop?.currency)}` : undefined}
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
