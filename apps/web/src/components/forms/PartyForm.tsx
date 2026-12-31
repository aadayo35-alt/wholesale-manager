/**
 * Party form - creates or edits a customer or a supplier.
 *
 * Both parties share the same shape, so one component serves both screens.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiSendData, ApiError } from '@/lib/apiClient';
import { patchCachedLists } from '@/lib/optimistic';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, TextArea, TextInput } from '@/components/ui/Form';
import type { Customer, Supplier } from '@wholesale/types';

interface PartyFormProps {
  open: boolean;
  onClose: () => void;
  type: 'customer' | 'supplier';
  /** When set the form edits this party instead of creating a new one. */
  party?: Customer | Supplier | null;
}

interface FormState {
  name: string;
  phone: string;
  address: string;
  openingBalance: string;
  isActive: boolean;
}

const emptyForm: FormState = {
  name: '',
  phone: '',
  address: '',
  openingBalance: '0',
  isActive: true,
};

export function PartyForm({ open, onClose, type, party }: PartyFormProps) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const isCustomer = type === 'customer';
  const collection = isCustomer ? 'customers' : 'suppliers';
  const label = isCustomer ? 'customer' : 'supplier';

  useEffect(() => {
    if (!open) return;
    if (party) {
      setForm({
        name: party.name,
        phone: party.phone ?? '',
        address: party.address ?? '',
        openingBalance: String(party.openingBalance),
        isActive: party.isActive,
      });
    } else {
      setForm(emptyForm);
    }
    setError(null);
    setFieldErrors({});
  }, [open, party]);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        ...(party ? {} : { openingBalance: Number(form.openingBalance) || 0 }),
        isActive: form.isActive,
      };

      return party
        ? apiSendData<Customer | Supplier>(`/${collection}/${party.id}`, 'PUT', body)
        : apiSendData<Customer | Supplier>(`/${collection}`, 'POST', body);
    },
    // Editing a party only changes contact details, so the cached list is
    // updated straight away. If the server rejects the change the previous
    // list is restored and the error is shown.
    onMutate: async () => {
      if (!party) return undefined;
      const restore = patchCachedLists<Customer & Supplier>(
        queryClient,
        [[collection]],
        (item) =>
          item.id === party.id
            ? {
                ...item,
                name: form.name.trim(),
                phone: form.phone.trim() || null,
                address: form.address.trim() || null,
                isActive: form.isActive,
              }
            : item,
      );
      return { restore };
    },
    onError: (caught, _variables, context) => {
      context?.restore();
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError(`The ${label} could not be saved.`);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
    onSettled: () => {
      // The server response is the source of truth, so the list is reloaded
      // once the optimistic change has been confirmed or rolled back.
      void queryClient.invalidateQueries({ queryKey: [collection] });
    },
  });

  const update = (patch: Partial<FormState>): void => {
    setForm((current) => ({ ...current, ...patch }));
  };

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={party ? `Edit ${label}` : `Add ${label}`}
      description={
        party
          ? `Update the details of this ${label}.`
          : `Create a ${label} to start recording their ${isCustomer ? 'sales' : 'purchases'}.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={form.name.trim().length < 2}
          >
            {party ? 'Save changes' : `Add ${label}`}
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="party-name" required error={errorFor('name')}>
          <TextInput
            id="party-name"
            value={form.name}
            onChange={(event) => update({ name: event.target.value })}
            placeholder={isCustomer ? 'e.g. Al-Madina Store' : 'e.g. National Foods'}
            error={Boolean(errorFor('name'))}
          />
        </Field>

        <Field label="Phone" htmlFor="party-phone" error={errorFor('phone')}>
          <TextInput
            id="party-phone"
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(event) => update({ phone: event.target.value })}
            placeholder="e.g. 03001234567"
            error={Boolean(errorFor('phone'))}
          />
        </Field>

        {!party ? (
          <Field
            label="Opening balance"
            htmlFor="party-opening-balance"
            hint={
              isCustomer
                ? 'Amount the customer already owed you before using this system.'
                : 'Amount you already owed this supplier before using this system.'
            }
            error={errorFor('openingBalance')}
          >
            <TextInput
              id="party-opening-balance"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={form.openingBalance}
              onChange={(event) => update({ openingBalance: event.target.value })}
            />
          </Field>
        ) : (
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-navy-600 focus:ring-navy-600"
                checked={form.isActive}
                onChange={(event) => update({ isActive: event.target.checked })}
              />
              Active
            </label>
          </div>
        )}

        <Field label="Address" htmlFor="party-address" className="sm:col-span-2">
          <TextArea
            id="party-address"
            value={form.address}
            onChange={(event) => update({ address: event.target.value })}
            placeholder="Optional address"
          />
        </Field>
      </div>
    </Modal>
  );
}
