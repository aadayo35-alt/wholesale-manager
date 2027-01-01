/**
 * Stock adjustment form - corrects the stock of a product.
 *
 * Used for damaged or expired goods, a physical recount or a correction of a
 * wrong entry. Every adjustment is recorded in the stock movement ledger.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { STOCK_ADJUSTMENT_REASONS, STOCK_ADJUSTMENT_TYPES } from '@wholesale/constants';
import { apiSendData, ApiError } from '@/lib/apiClient';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, SelectInput, TextArea, TextInput } from '@/components/ui/Form';
import { ProductPicker } from './ProductPicker';
import type { StockAdjustment } from '@wholesale/types';

interface StockAdjustmentFormProps {
  open: boolean;
  onClose: () => void;
  initialProductId?: string | null;
}

export function StockAdjustmentForm({ open, onClose, initialProductId }: StockAdjustmentFormProps) {
  const queryClient = useQueryClient();

  const [productId, setProductId] = useState(initialProductId ?? '');
  const [type, setType] = useState<string>('ADD');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<string>('DAMAGE');
  const [unitCost, setUnitCost] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!open) return;
    setProductId(initialProductId ?? '');
    setType('ADD');
    setQuantity('');
    setReason('DAMAGE');
    setUnitCost('');
    setNotes('');
    setError(null);
    setFieldErrors({});
  }, [open, initialProductId]);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        productId,
        type,
        quantity: Number(quantity) || 0,
        reason,
        unitCost: Number(unitCost) || undefined,
        notes: notes.trim() || null,
      };
      return apiSendData<StockAdjustment>('/adjustments', 'POST', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['adjustments'] });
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
        setError('The adjustment could not be recorded.');
      }
    },
  });

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust stock"
      description="Correct the stock of a product. The change is recorded in the movement history."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={!productId || (Number(quantity) || 0) <= 0}
          >
            Save adjustment
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="space-y-4">
        <ProductPicker
          value={productId}
          onChange={setProductId}
          label="Product"
          id="adjustment-product"
          error={Boolean(errorFor('productId'))}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Adjustment type" htmlFor="adjustment-type" required>
            <SelectInput
              id="adjustment-type"
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setQuantity('');
              }}
            >
              {STOCK_ADJUSTMENT_TYPES.map((option) => (
                <option key={option} value={option}>
                  {option === 'ADD'
                    ? 'Add stock'
                    : option === 'SUBTRACT'
                      ? 'Remove stock'
                      : 'Set counted quantity'}
                </option>
              ))}
            </SelectInput>
          </Field>

          <Field
            label={type === 'SET' ? 'Counted quantity' : 'Quantity'}
            htmlFor="adjustment-quantity"
            required
            error={errorFor('quantity')}
            hint={type === 'SET' ? 'Enter the quantity you counted in the shop.' : undefined}
          >
            <TextInput
              id="adjustment-quantity"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              error={Boolean(errorFor('quantity'))}
            />
          </Field>
        </div>

        {type === 'ADD' ? (
          <Field
            label="Cost of one piece"
            htmlFor="adjustment-unit-cost"
            hint="Leave empty to use the purchase price of the product."
          >
            <TextInput
              id="adjustment-unit-cost"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={unitCost}
              onChange={(event) => setUnitCost(event.target.value)}
            />
          </Field>
        ) : null}

        <Field label="Reason" htmlFor="adjustment-reason" required>
          <SelectInput
            id="adjustment-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            {STOCK_ADJUSTMENT_REASONS.map((option) => (
              <option key={option} value={option}>
                {option.replace('_', ' ')}
              </option>
            ))}
          </SelectInput>
        </Field>

        <Field label="Notes" htmlFor="adjustment-notes">
          <TextArea
            id="adjustment-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional notes"
          />
        </Field>
      </div>
    </Modal>
  );
}
