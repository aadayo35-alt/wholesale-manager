/**
 * Product form - creates a product or edits an existing one.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PACK_UNITS, UNITS } from '@wholesale/constants';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { patchCachedLists } from '@/lib/optimistic';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, SelectInput, TextArea, TextInput } from '@/components/ui/Form';
import type { Category, Product } from '@wholesale/types';

interface ProductFormProps {
  open: boolean;
  onClose: () => void;
  /** When set the form edits this product instead of creating a new one. */
  product?: Product | null;
}

interface FormState {
  sku: string;
  name: string;
  description: string;
  categoryId: string;
  unit: string;
  packSize: string;
  packUnit: string;
  purchasePrice: string;
  salePrice: string;
  taxRate: string;
  stockQuantity: string;
  reorderLevel: string;
  isActive: boolean;
}

const emptyForm: FormState = {
  sku: '',
  name: '',
  description: '',
  categoryId: '',
  unit: 'PIECE',
  packSize: '1',
  packUnit: 'CARTON',
  purchasePrice: '0',
  salePrice: '0',
  taxRate: '0',
  stockQuantity: '0',
  reorderLevel: '0',
  isActive: true,
};

export function ProductForm({ open, onClose, product }: ProductFormProps) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiGetData<Category[]>('/categories'),
    enabled: open,
  });

  // Load the product being edited into the form.
  useEffect(() => {
    if (!open) return;
    if (product) {
      setForm({
        sku: product.sku,
        name: product.name,
        description: product.description ?? '',
        categoryId: product.categoryId ?? '',
        unit: product.unit,
        packSize: String(product.packSize ?? 1),
        packUnit: product.packUnit ?? 'CARTON',
        purchasePrice: String(product.purchasePrice),
        salePrice: String(product.salePrice),
        taxRate: String(product.taxRate),
        stockQuantity: String(product.stockQuantity),
        reorderLevel: String(product.reorderLevel),
        isActive: product.isActive,
      });
    } else {
      setForm(emptyForm);
    }
    setError(null);
    setFieldErrors({});
  }, [open, product]);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        sku: form.sku.trim(),
        name: form.name.trim(),
        description: form.description.trim() || null,
        categoryId: form.categoryId || null,
        unit: form.unit,
        packSize: Number(form.packSize) || 1,
        packUnit: form.packSize && Number(form.packSize) > 1 ? form.packUnit : null,
        purchasePrice: Number(form.purchasePrice) || 0,
        salePrice: Number(form.salePrice) || 0,
        taxRate: Number(form.taxRate) || 0,
        stockQuantity: Number(form.stockQuantity) || 0,
        reorderLevel: Number(form.reorderLevel) || 0,
        isActive: form.isActive,
      };

      return product
        ? apiSendData<Product>(`/products/${product.id}`, 'PUT', body)
        : apiSendData<Product>('/products', 'POST', body);
    },
    // Editing a product only changes its details, so the cached lists are
    // patched right away. The previous content is restored if the server
    // rejects the change.
    onMutate: async () => {
      if (!product) return undefined;

      const apply = (item: Product): Product =>
        item.id === product.id
          ? {
              ...item,
              sku: form.sku.trim(),
              name: form.name.trim(),
              description: form.description.trim() || null,
              purchasePrice: Number(form.purchasePrice) || 0,
              salePrice: Number(form.salePrice) || 0,
              taxRate: Number(form.taxRate) || 0,
              reorderLevel: Number(form.reorderLevel) || 0,
              isActive: form.isActive,
            }
          : item;

      const restoreProducts = patchCachedLists<Product>(queryClient, [['products']], apply);

      return {
        restore: () => {
          restoreProducts();
        },
      };
    },
    onError: (caught, _variables, context) => {
      context?.restore();
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError('The product could not be saved.');
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
  });

  const update = (patch: Partial<FormState>): void => {
    setForm((current) => ({ ...current, ...patch }));
  };

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];

  const canSubmit = form.sku.trim().length >= 2 && form.name.trim().length >= 2;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product ? 'Edit product' : 'Add product'}
      description={
        product
          ? 'Update the details of this product.'
          : 'Create a product to start tracking its stock and prices.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={!canSubmit}
          >
            {product ? 'Save changes' : 'Add product'}
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Product name" htmlFor="product-name" required error={errorFor('name')}>
          <TextInput
            id="product-name"
            value={form.name}
            onChange={(event) => update({ name: event.target.value })}
            placeholder="e.g. Sitara Biscuit 20g"
            error={Boolean(errorFor('name'))}
          />
        </Field>

        <Field label="SKU / Code" htmlFor="product-sku" required error={errorFor('sku')}>
          <TextInput
            id="product-sku"
            value={form.sku}
            onChange={(event) => update({ sku: event.target.value.toUpperCase() })}
            placeholder="e.g. CONF-001"
            error={Boolean(errorFor('sku'))}
          />
        </Field>

        <Field label="Category" htmlFor="product-category">
          <SelectInput
            id="product-category"
            value={form.categoryId}
            onChange={(event) => update({ categoryId: event.target.value })}
          >
            <option value="">Uncategorised</option>
            {(categoriesQuery.data ?? []).map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </SelectInput>
        </Field>

        <Field label="Unit" htmlFor="product-unit" error={errorFor('unit')}>
          <SelectInput
            id="product-unit"
            value={form.unit}
            onChange={(event) => update({ unit: event.target.value })}
          >
            {UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </SelectInput>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Pieces per pack"
            htmlFor="product-pack-size"
            error={errorFor('packSize')}
            hint="How many pieces one pack holds (24 for a carton, 12 for a dozen)."
          >
            <TextInput
              id="product-pack-size"
              type="number"
              inputMode="numeric"
              step="1"
              min="1"
              value={form.packSize}
              onChange={(event) => update({ packSize: event.target.value })}
            />
          </Field>

          <Field label="Pack name" htmlFor="product-pack-unit" error={errorFor('packUnit')}>
            <SelectInput
              id="product-pack-unit"
              value={form.packUnit}
              onChange={(event) => update({ packUnit: event.target.value })}
              disabled={Number(form.packSize) <= 1}
            >
              {PACK_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        <Field label="Purchase price" htmlFor="product-purchase-price" error={errorFor('purchasePrice')}>
          <TextInput
            id="product-purchase-price"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={form.purchasePrice}
            onChange={(event) => update({ purchasePrice: event.target.value })}
          />
        </Field>

        <Field label="Sale price" htmlFor="product-sale-price" error={errorFor('salePrice')}>
          <TextInput
            id="product-sale-price"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={form.salePrice}
            onChange={(event) => update({ salePrice: event.target.value })}
          />
        </Field>

        <Field
          label="Opening stock"
          htmlFor="product-stock"
          error={errorFor('stockQuantity')}
          hint={
            product
              ? 'Stock is changed from Inventory through a stock adjustment.'
              : undefined
          }
        >
          <TextInput
            id="product-stock"
            type="number"
            inputMode="numeric"
            min="0"
            value={form.stockQuantity}
            onChange={(event) => update({ stockQuantity: event.target.value })}
            disabled={Boolean(product)}
          />
        </Field>

        <Field
          label="Reorder level"
          htmlFor="product-reorder"
          hint="Low stock alerts appear at or below this quantity."
          error={errorFor('reorderLevel')}
        >
          <TextInput
            id="product-reorder"
            type="number"
            inputMode="numeric"
            min="0"
            value={form.reorderLevel}
            onChange={(event) => update({ reorderLevel: event.target.value })}
          />
        </Field>

        <Field label="Tax rate (%)" htmlFor="product-tax" error={errorFor('taxRate')}>
          <TextInput
            id="product-tax"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            max="100"
            value={form.taxRate}
            onChange={(event) => update({ taxRate: event.target.value })}
          />
        </Field>

        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-navy-600 focus:ring-navy-600"
              checked={form.isActive}
              onChange={(event) => update({ isActive: event.target.checked })}
            />
            Product is active
          </label>
        </div>

        <Field label="Description" htmlFor="product-description" className="sm:col-span-2">
          <TextArea
            id="product-description"
            value={form.description}
            onChange={(event) => update({ description: event.target.value })}
            placeholder="Optional notes about this product"
          />
        </Field>
      </div>
    </Modal>
  );
}
