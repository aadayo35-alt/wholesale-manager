/**
 * Return form - records goods returned by a customer or sent back to a
 * supplier.
 *
 * A return is always linked to an existing invoice or purchase bill: the
 * customer / supplier is derived from that document and only the products on
 * that document can be returned.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, SelectInput, TextArea, TextInput } from '@/components/ui/Form';
import { formatCurrency } from '@/lib/format';
import type {
  Paginated,
  Purchase,
  PurchaseReturn,
  Sale,
  SaleReturn,
} from '@wholesale/types';

interface ReturnFormProps {
  open: boolean;
  onClose: () => void;
  type: 'sale' | 'purchase';
  initialSaleId?: string | null;
  initialPurchaseId?: string | null;
}

interface LineItem {
  key: string;
  productId: string;
  quantity: string;
  price: string;
}

let lineCounter = 0;
function nextKey(): string {
  lineCounter += 1;
  return `return-line-${lineCounter}`;
}

function emptyLine(): LineItem {
  return { key: nextKey(), productId: '', quantity: '1', price: '0' };
}

export function ReturnForm({
  open,
  onClose,
  type,
  initialSaleId,
  initialPurchaseId,
}: ReturnFormProps) {
  const queryClient = useQueryClient();
  const { shop } = useAuth();
  const isSale = type === 'sale';

  const [saleId, setSaleId] = useState(initialSaleId ?? '');
  const [purchaseId, setPurchaseId] = useState(initialPurchaseId ?? '');
  const [items, setItems] = useState<LineItem[]>([emptyLine()]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const salesQuery = useQuery({
    queryKey: ['sales', 'return-form'],
    queryFn: () => apiGetData<Paginated<Sale>>('/sales', { page: 1, pageSize: 100 }),
    enabled: open && isSale,
  });

  const purchasesQuery = useQuery({
    queryKey: ['purchases', 'return-form'],
    queryFn: () => apiGetData<Paginated<Purchase>>('/purchases', { page: 1, pageSize: 100 }),
    enabled: open && !isSale,
  });

  // The list endpoint does not carry the line items, so the selected document
  // is loaded in full to know which products may be returned.
  const saleDetailQuery = useQuery({
    queryKey: ['sales', 'detail', saleId],
    queryFn: () => apiGetData<Sale>(`/sales/${saleId}`),
    enabled: open && isSale && Boolean(saleId),
  });

  const purchaseDetailQuery = useQuery({
    queryKey: ['purchases', 'detail', purchaseId],
    queryFn: () => apiGetData<Purchase>(`/purchases/${purchaseId}`),
    enabled: open && !isSale && Boolean(purchaseId),
  });

  useEffect(() => {
    if (!open) return;
    setSaleId(initialSaleId ?? '');
    setPurchaseId(initialPurchaseId ?? '');
    setItems([emptyLine()]);
    setNotes('');
    setError(null);
    setFieldErrors({});
  }, [open, initialSaleId, initialPurchaseId]);

  const selectedSale = useMemo(
    () => (salesQuery.data?.items ?? []).find((sale) => sale.id === saleId),
    [salesQuery.data, saleId],
  );

  const selectedPurchase = useMemo(
    () => (purchasesQuery.data?.items ?? []).find((purchase) => purchase.id === purchaseId),
    [purchasesQuery.data, purchaseId],
  );

  const saleDetail = saleDetailQuery.data;
  const purchaseDetail = purchaseDetailQuery.data;

  /**
   * The products that may be returned, taken from the selected document.
   * `maxQuantity` is the quantity that was invoiced / received.
   */
  const returnableProducts = useMemo(() => {
    if (isSale) {
      return (saleDetail?.items ?? []).map((item) => ({
        productId: item.productId,
        label: `${item.productName} (${item.sku})`,
        maxQuantity: item.quantity,
        price: item.unitPrice,
      }));
    }
    return (purchaseDetail?.items ?? []).map((item) => ({
      productId: item.productId,
      label: `${item.productName} (${item.sku})`,
      maxQuantity: item.quantity,
      price: item.unitCost,
    }));
  }, [isSale, saleDetail, purchaseDetail]);

  const documentSelected = isSale
    ? Boolean(selectedSale) && Boolean(saleDetail)
    : Boolean(selectedPurchase) && Boolean(purchaseDetail);
  const partyName = isSale
    ? (saleDetail?.customerName ?? selectedSale?.customerName ?? 'Walk-in customer')
    : (purchaseDetail?.supplierName ?? selectedPurchase?.supplierName ?? 'Unnamed supplier');

  // Re-fill the lines when the selected document (or its items) changes.
  useEffect(() => {
    if (!documentSelected || returnableProducts.length === 0) return;
    setItems(
      returnableProducts.map((product) => ({
        key: nextKey(),
        productId: product.productId,
        quantity: '1',
        price: String(product.price),
      })),
    );
  }, [saleId, purchaseId, documentSelected, returnableProducts]);

  const total = useMemo(
    () =>
      items.reduce((sum, item) => {
        if (!item.productId) return sum;
        return sum + (Number(item.quantity) || 0) * (Number(item.price) || 0);
      }, 0),
    [items],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const lineItems = items
        .filter((item) => item.productId)
        .map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity) || 0,
          ...(isSale
            ? { unitPrice: Number(item.price) || 0 }
            : { unitCost: Number(item.price) || 0 }),
        }));

      const body = isSale
        ? {
            saleId,
            notes: notes.trim() || null,
            items: lineItems,
          }
        : {
            purchaseId,
            notes: notes.trim() || null,
            items: lineItems,
          };

      return isSale
        ? apiSendData<SaleReturn>('/sale-returns', 'POST', body)
        : apiSendData<PurchaseReturn>('/purchase-returns', 'POST', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError('The return could not be recorded.');
      }
    },
  });

  const updateItem = (key: string, patch: Partial<LineItem>): void => {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  };

  const selectProduct = (key: string, productId: string): void => {
    const product = returnableProducts.find((candidate) => candidate.productId === productId);
    updateItem(key, { productId, price: product ? String(product.price) : '0' });
  };

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];

  const quantityIsValid = items.every((item) => {
    if (!item.productId) return true;
    const allowed = returnableProducts.find(
      (candidate) => candidate.productId === item.productId,
    )?.maxQuantity;
    const quantity = Number(item.quantity) || 0;
    return quantity > 0 && (allowed === undefined || quantity <= allowed);
  });

  const hasValidItem = items.some(
    (item) => item.productId && (Number(item.quantity) || 0) > 0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isSale ? 'Record a sale return' : 'Record a purchase return'}
      description={
        isSale
          ? 'Goods taken back by the customer go back into the stock.'
          : 'Goods sent back to the supplier are removed from the stock.'
      }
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
            disabled={!documentSelected || !hasValidItem || !quantityIsValid}
          >
            Save return
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="space-y-4">
        {isSale ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Original invoice" htmlFor="return-sale" error={errorFor('saleId')}>
              <SelectInput
                id="return-sale"
                value={saleId}
                onChange={(event) => setSaleId(event.target.value)}
              >
                <option value="">Select the invoice</option>
                {(salesQuery.data?.items ?? []).map((sale) => (
                  <option key={sale.id} value={sale.id}>
                    {sale.invoiceNumber} - {sale.customerName ?? 'Walk-in'}
                  </option>
                ))}
              </SelectInput>
            </Field>

            <Field label="Customer" htmlFor="return-customer">
              <TextInput
                id="return-customer"
                value={selectedSale ? partyName : ''}
                disabled
                placeholder="Taken from the selected invoice"
              />
            </Field>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Original purchase" htmlFor="return-purchase" error={errorFor('purchaseId')}>
              <SelectInput
                id="return-purchase"
                value={purchaseId}
                onChange={(event) => setPurchaseId(event.target.value)}
              >
                <option value="">Select the purchase</option>
                {(purchasesQuery.data?.items ?? []).map((purchase) => (
                  <option key={purchase.id} value={purchase.id}>
                    {purchase.referenceNumber} - {purchase.supplierName ?? 'Unnamed'}
                  </option>
                ))}
              </SelectInput>
            </Field>

            <Field label="Supplier" htmlFor="return-supplier">
              <TextInput
                id="return-supplier"
                value={selectedPurchase ? partyName : ''}
                disabled
                placeholder="Taken from the selected purchase"
              />
            </Field>
          </div>
        )}

        {!documentSelected ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Select the {isSale ? 'invoice' : 'purchase'} the goods are being returned against.
          </p>
        ) : null}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy-900">Items returned</h3>
          </div>

          {documentSelected ? (
            <div className="space-y-3">
              {items.map((item, index) => {
                const product = returnableProducts.find(
                  (candidate) => candidate.productId === item.productId,
                );
                const lineTotal = (Number(item.quantity) || 0) * (Number(item.price) || 0);
                const quantity = Number(item.quantity) || 0;
                const overLimit = product !== undefined && quantity > product.maxQuantity;

                return (
                  <div
                    key={item.key}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <Field label={`Item ${index + 1}`} htmlFor={`return-product-${item.key}`}>
                          <SelectInput
                            id={`return-product-${item.key}`}
                            value={item.productId}
                            onChange={(event) => selectProduct(item.key, event.target.value)}
                          >
                            <option value="">Select a product</option>
                            {returnableProducts.map((candidate) => (
                              <option key={candidate.productId} value={candidate.productId}>
                                {candidate.label}
                              </option>
                            ))}
                          </SelectInput>
                        </Field>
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

                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Field
                        label="Quantity"
                        htmlFor={`return-qty-${item.key}`}
                        error={overLimit ? `Max ${product?.maxQuantity}` : undefined}
                      >
                        <TextInput
                          id={`return-qty-${item.key}`}
                          type="number"
                          inputMode="numeric"
                          min="1"
                          max={product?.maxQuantity}
                          step="1"
                          value={item.quantity}
                          onChange={(event) => updateItem(item.key, { quantity: event.target.value })}
                          disabled={!item.productId}
                        />
                      </Field>

                      <Field
                        label={isSale ? 'Unit price' : 'Unit cost'}
                        htmlFor={`return-price-${item.key}`}
                      >
                        <TextInput
                          id={`return-price-${item.key}`}
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={item.price}
                          onChange={(event) => updateItem(item.key, { price: event.target.value })}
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
                            {product.maxQuantity} {isSale ? 'invoiced' : 'received'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500">
              The products of the selected document will be listed here.
            </p>
          )}
        </div>

        <Field label="Notes" htmlFor="return-notes">
          <TextArea
            id="return-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Reason for the return, optional"
          />
        </Field>
      </div>
    </Modal>
  );
}
