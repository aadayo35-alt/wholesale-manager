/**
 * Sale form - records a new invoice with line items.
 *
 * The form mirrors the way a sale is entered at the counter: pick the
 * customer, add the products, adjust the quantities and the amount received.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, SelectInput, TextArea, TextInput } from '@/components/ui/Form';
import { ProductPicker } from './ProductPicker';
import { formatCurrency } from '@/lib/format';
import { PAYMENT_METHODS } from '@wholesale/constants';
import type { Customer, Paginated, Product, Sale } from '@wholesale/types';

interface SaleFormProps {
  open: boolean;
  onClose: () => void;
  /** Pre-select a customer, e.g. when opening from the customer ledger. */
  initialCustomerId?: string | null;
}

interface LineItem {
  key: string;
  productId: string;
  quantity: string;
  /** The unit the quantity is entered in ("PIECE" or the pack of the product). */
  unitLabel: string;
  unitPrice: string;
  discount: string;
}

/**
 * The price of one unit.
 *
 * The price of the product is the price of one piece, so a pack costs as
 * many pieces as the pack holds.
 */
function priceOfUnit(product: Product, unitLabel: string): number {
  if (unitLabel !== 'PIECE' && product.packSize > 1) {
    return Number(product.salePrice) * product.packSize;
  }
  return Number(product.salePrice);
}

let lineCounter = 0;
function nextKey(): string {
  lineCounter += 1;
  return `line-${lineCounter}`;
}

function emptyLine(): LineItem {
  return {
    key: nextKey(),
    productId: '',
    quantity: '1',
    unitLabel: 'PIECE',
    unitPrice: '0',
    discount: '0',
  };
}

export function SaleForm({ open, onClose, initialCustomerId }: SaleFormProps) {
  const queryClient = useQueryClient();
  const { shop } = useAuth();

  const [customerId, setCustomerId] = useState<string>(initialCustomerId ?? '');
  const [items, setItems] = useState<LineItem[]>([emptyLine()]);
  const [extraDiscount, setExtraDiscount] = useState('0');
  const [paidAmount, setPaidAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<string>('CASH');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiGetData<Customer[]>('/customers'),
    enabled: open,
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'sale-form'],
    queryFn: () => apiGetData<Paginated<Product>>('/products', { page: 1, pageSize: 200 }),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setCustomerId(initialCustomerId ?? '');
    setItems([emptyLine()]);
    setExtraDiscount('0');
    setPaidAmount('0');
    setPaymentMethod('CASH');
    setNotes('');
    setError(null);
    setFieldErrors({});
  }, [open, initialCustomerId]);

  const productsById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of productsQuery.data?.items ?? []) map.set(product.id, product);
    return map;
  }, [productsQuery.data]);

  const totals = useMemo(() => {
    let subtotal = 0;
    for (const item of items) {
      if (!item.productId) continue;
      const quantity = Number(item.quantity) || 0;
      const unitPrice = Number(item.unitPrice) || 0;
      const discount = Number(item.discount) || 0;
      const product = productsById.get(item.productId);
      const taxRate = product?.taxRate ?? 0;
      const net = quantity * unitPrice - discount;
      subtotal += net + (net * taxRate) / 100;
    }
    const total = Math.max(0, subtotal - (Number(extraDiscount) || 0));
    return { subtotal, total };
  }, [items, productsById, extraDiscount]);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        customerId: customerId || null,
        discount: Number(extraDiscount) || 0,
        paidAmount: Number(paidAmount) || 0,
        paymentMethod,
        notes: notes.trim() || null,
        items: items
          .filter((item) => item.productId)
          .map((item) => ({
            productId: item.productId,
            quantity: Number(item.quantity) || 0,
            unitLabel: item.unitLabel,
            unitPrice: Number(item.unitPrice) || 0,
            discount: Number(item.discount) || 0,
          })),
      };
      return apiSendData<Sale>('/sales', 'POST', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError('The sale could not be recorded.');
      }
    },
  });

  const updateItem = (key: string, patch: Partial<LineItem>): void => {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  /**
   * Picking a product fills in its sale price by default.
   *
   * A product that is sold in packs starts in the pack unit, and the price
   * of one pack is the price of one piece times the size of the pack.
   */
  const selectProduct = (key: string, productId: string): void => {
    const product = productsById.get(productId);
    const packUnit = product && product.packSize > 1 && product.packUnit ? product.packUnit : null;
    updateItem(key, {
      productId,
      unitLabel: packUnit ?? 'PIECE',
      unitPrice: product ? String(priceOfUnit(product, packUnit ?? 'PIECE')) : '0',
    });
  };

  /** Changing the unit keeps the price of the line in step. */
  const changeUnit = (key: string, unitLabel: string): void => {
    const item = items.find((candidate) => candidate.key === key);
    const product = item ? productsById.get(item.productId) : undefined;
    const packUnit = product && product.packSize > 1 && product.packUnit ? product.packUnit : null;
    updateItem(key, {
      unitLabel,
      unitPrice: product ? String(priceOfUnit(product, unitLabel)) : item?.unitPrice ?? '0',
    });
  };

  const addItem = (): void => {
    setItems((current) => [...current, emptyLine()]);
  };

  const removeItem = (key: string): void => {
    setItems((current) => (current.length === 1 ? current : current.filter((item) => item.key !== key)));
  };

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];
  const hasValidItem = items.some(
    (item) => item.productId && (Number(item.quantity) || 0) > 0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a sale"
      description="Enter the items sold. Stock is reduced as soon as the sale is saved."
      size="lg"
      footer={
        <>
          <div className="mr-auto text-sm">
            <span className="text-slate-500">Total </span>
            <span className="ml-2 font-semibold text-navy-900">
              {formatCurrency(totals.total, shop?.currency)}
            </span>
          </div>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={!hasValidItem}
          >
            Save sale
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Customer" htmlFor="sale-customer" error={errorFor('customerId')}>
            <SelectInput
              id="sale-customer"
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
            >
              <option value="">Walk-in customer (no ledger)</option>
              {(customersQuery.data ?? [])
                .filter((customer) => customer.isActive)
                .map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} - {customer.code}
                  </option>
                ))}
            </SelectInput>
          </Field>

          <Field label="Amount received" htmlFor="sale-paid" error={errorFor('paidAmount')}>
            <TextInput
              id="sale-paid"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={paidAmount}
              onChange={(event) => setPaidAmount(event.target.value)}
            />
          </Field>

          <Field label="Method" htmlFor="sale-method" error={errorFor('paymentMethod')}>
            <SelectInput
              id="sale-method"
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
            >
              {PAYMENT_METHODS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy-900">Items</h3>
            <Button variant="secondary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={addItem} type="button">
              Add item
            </Button>
          </div>

          <div className="space-y-3">
            {items.map((item, index) => {
              const product = productsById.get(item.productId);
              const lineTotal =
                (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0) -
                (Number(item.discount) || 0);

              return (
                <div
                  key={item.key}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <ProductPicker
                        value={item.productId}
                        onChange={(productId) => selectProduct(item.key, productId)}
                        label={`Item ${index + 1}`}
                        id={`sale-product-${item.key}`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(item.key)}
                      disabled={items.length === 1}
                      className="mt-7 rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    <Field label="Quantity" htmlFor={`qty-${item.key}`}>
                      <TextInput
                        id={`qty-${item.key}`}
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(event) => updateItem(item.key, { quantity: event.target.value })}
                        disabled={!item.productId}
                      />
                    </Field>

                    {product && product.packSize > 1 && product.packUnit ? (
                      <Field label="Unit" htmlFor={`unit-${item.key}`}>
                        <SelectInput
                          id={`unit-${item.key}`}
                          value={item.unitLabel}
                          onChange={(event) => changeUnit(item.key, event.target.value)}
                          disabled={!item.productId}
                        >
                          <option value="PIECE">PIECE</option>
                          <option value={product.packUnit}>{product.packUnit}</option>
                        </SelectInput>
                      </Field>
                    ) : null}

                    <Field label="Unit price" htmlFor={`price-${item.key}`}>
                      <TextInput
                        id={`price-${item.key}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={item.unitPrice}
                        onChange={(event) => updateItem(item.key, { unitPrice: event.target.value })}
                        disabled={!item.productId}
                      />
                    </Field>

                    <Field label="Discount" htmlFor={`discount-${item.key}`}>
                      <TextInput
                        id={`discount-${item.key}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={item.discount}
                        onChange={(event) => updateItem(item.key, { discount: event.target.value })}
                        disabled={!item.productId}
                      />
                    </Field>

                    <div className="flex flex-col justify-end pb-1">
                      <span className="text-xs text-slate-500">Line total</span>
                      <span className="text-sm font-semibold text-navy-900">
                        {formatCurrency(lineTotal, shop?.currency)}
                      </span>
                      {product ? (
                        <span className="text-xs text-slate-500">
                          {product.stockQuantity} {product.unit.toLowerCase()} in stock
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Extra discount on the whole invoice"
            htmlFor="sale-extra-discount"
            error={errorFor('discount')}
          >
            <TextInput
              id="sale-extra-discount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={extraDiscount}
              onChange={(event) => setExtraDiscount(event.target.value)}
            />
          </Field>

          <Field label="Notes" htmlFor="sale-notes">
            <TextArea
              id="sale-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional notes for this invoice"
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
