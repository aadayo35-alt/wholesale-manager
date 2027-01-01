/**
 * Purchase form - records stock received from a supplier.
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
import type { Paginated, Product, Purchase, Supplier } from '@wholesale/types';

interface PurchaseFormProps {
  open: boolean;
  onClose: () => void;
  initialSupplierId?: string | null;
}

interface LineItem {
  key: string;
  productId: string;
  quantity: string;
  /** The unit the quantity is entered in ("PIECE" or the pack of the product). */
  unitLabel: string;
  unitCost: string;
}

let lineCounter = 0;
function nextKey(): string {
  lineCounter += 1;
  return `purchase-line-${lineCounter}`;
}

function emptyLine(): LineItem {
  return { key: nextKey(), productId: '', quantity: '1', unitLabel: 'PIECE', unitCost: '0' };
}

/**
 * The cost of one unit.
 *
 * The purchase price of the product is the price of one piece, so a pack
 * costs as many pieces as the pack holds.
 */
function costOfUnit(product: Product, unitLabel: string): number {
  if (unitLabel !== 'PIECE' && product.packSize > 1) {
    return Number(product.purchasePrice) * product.packSize;
  }
  return Number(product.purchasePrice);
}

export function PurchaseForm({ open, onClose, initialSupplierId }: PurchaseFormProps) {
  const queryClient = useQueryClient();
  const { shop } = useAuth();

  const [supplierId, setSupplierId] = useState<string>(initialSupplierId ?? '');
  const [items, setItems] = useState<LineItem[]>([emptyLine()]);
  const [paidAmount, setPaidAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiGetData<Supplier[]>('/suppliers'),
    enabled: open,
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'purchase-form'],
    queryFn: () => apiGetData<Paginated<Product>>('/products', { page: 1, pageSize: 200 }),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setSupplierId(initialSupplierId ?? '');
    setItems([emptyLine()]);
    setPaidAmount('0');
    setNotes('');
    setError(null);
    setFieldErrors({});
  }, [open, initialSupplierId]);

  const productsById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of productsQuery.data?.items ?? []) map.set(product.id, product);
    return map;
  }, [productsQuery.data]);

  const total = useMemo(
    () =>
      items.reduce((sum, item) => {
        if (!item.productId) return sum;
        return sum + (Number(item.quantity) || 0) * (Number(item.unitCost) || 0);
      }, 0),
    [items],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        supplierId: supplierId || null,
        paidAmount: Number(paidAmount) || 0,
        notes: notes.trim() || null,
        items: items
          .filter((item) => item.productId)
          .map((item) => ({
            productId: item.productId,
            quantity: Number(item.quantity) || 0,
            unitLabel: item.unitLabel,
            unitCost: Number(item.unitCost) || 0,
          })),
      };
      return apiSendData<Purchase>('/purchases', 'POST', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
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
        setError('The purchase could not be recorded.');
      }
    },
  });

  const updateItem = (key: string, patch: Partial<LineItem>): void => {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  /**
   * Picking a product fills in its purchase price by default.
   *
   * A product that is bought in packs starts in the pack unit, and the price
   * of one pack is the price of one piece times the size of the pack.
   */
  const selectProduct = (key: string, productId: string): void => {
    const product = productsById.get(productId);
    const packUnit = product && product.packSize > 1 && product.packUnit ? product.packUnit : null;
    updateItem(key, {
      productId,
      unitLabel: packUnit ?? 'PIECE',
      unitCost: product ? String(costOfUnit(product, packUnit ?? 'PIECE')) : '0',
    });
  };

  /** Changing the unit keeps the price of the line in step. */
  const changeUnit = (key: string, unitLabel: string): void => {
    const item = items.find((candidate) => candidate.key === key);
    const product = item ? productsById.get(item.productId) : undefined;
    updateItem(key, {
      unitLabel,
      unitCost: product ? String(costOfUnit(product, unitLabel)) : item?.unitCost ?? '0',
    });
  };

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];
  const hasValidItem = items.some(
    (item) => item.productId && (Number(item.quantity) || 0) > 0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a purchase"
      description="Enter the stock received from the supplier. Stock is added as soon as the purchase is saved."
      size="lg"
      footer={
        <>
          <div className="mr-auto text-sm">
            <span className="text-slate-500">Total </span>
            <span className="ml-2 font-semibold text-navy-900">
              {formatCurrency(total, shop?.currency)}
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
            Save purchase
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Supplier" htmlFor="purchase-supplier" error={errorFor('supplierId')}>
            <SelectInput
              id="purchase-supplier"
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
            >
              <option value="">Unnamed supplier</option>
              {(suppliersQuery.data ?? [])
                .filter((supplier) => supplier.isActive)
                .map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name} - {supplier.code}
                  </option>
                ))}
            </SelectInput>
          </Field>

          <Field label="Amount paid" htmlFor="purchase-paid" error={errorFor('paidAmount')}>
            <TextInput
              id="purchase-paid"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={paidAmount}
              onChange={(event) => setPaidAmount(event.target.value)}
            />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy-900">Items received</h3>
            <Button variant="secondary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setItems((current) => [...current, emptyLine()])} type="button">
              Add item
            </Button>
          </div>

          <div className="space-y-3">
            {items.map((item, index) => {
              const product = productsById.get(item.productId);
              const lineTotal = (Number(item.quantity) || 0) * (Number(item.unitCost) || 0);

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
                        id={`purchase-product-${item.key}`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setItems((current) =>
                          current.length === 1
                            ? current
                            : current.filter((entry) => entry.key !== item.key),
                        )
                      }
                      disabled={items.length === 1}
                      className="mt-7 rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    <Field label="Quantity" htmlFor={`purchase-qty-${item.key}`}>
                      <TextInput
                        id={`purchase-qty-${item.key}`}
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
                      <Field label="Unit" htmlFor={`purchase-unit-${item.key}`}>
                        <SelectInput
                          id={`purchase-unit-${item.key}`}
                          value={item.unitLabel}
                          onChange={(event) => changeUnit(item.key, event.target.value)}
                          disabled={!item.productId}
                        >
                          <option value="PIECE">PIECE</option>
                          <option value={product.packUnit}>{product.packUnit}</option>
                        </SelectInput>
                      </Field>
                    ) : null}

                    <Field label="Unit cost" htmlFor={`purchase-cost-${item.key}`}>
                      <TextInput
                        id={`purchase-cost-${item.key}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={item.unitCost}
                        onChange={(event) => updateItem(item.key, { unitCost: event.target.value })}
                        disabled={!item.productId}
                      />
                    </Field>

                    <div className="col-span-2 flex flex-col justify-end pb-1">
                      <span className="text-xs text-slate-500">Line total</span>
                      <span className="text-sm font-semibold text-navy-900">
                        {formatCurrency(lineTotal, shop?.currency)}
                      </span>
                      {product ? (
                        <span className="text-xs text-slate-500">
                          Currently {product.stockQuantity} {product.unit.toLowerCase()} in stock
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <Field label="Notes" htmlFor="purchase-notes">
          <TextArea
            id="purchase-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional notes for this purchase"
          />
        </Field>
      </div>
    </Modal>
  );
}
