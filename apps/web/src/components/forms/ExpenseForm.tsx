/**
 * Expense form - records money the shop spent.
 *
 * An expense, a salary or the rent. The money is written to the book in the
 * same transaction as the expense, so the two always agree.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EXPENSE_KINDS, EXPENSE_PAYMENT_METHODS } from '@wholesale/constants';
import { apiSendData, ApiError } from '@/lib/apiClient';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, SelectInput, TextArea, TextInput } from '@/components/ui/Form';
import type { Expense } from '@wholesale/types';

interface ExpenseFormProps {
  open: boolean;
  onClose: () => void;
}

const KIND_LABELS: Record<string, string> = {
  EXPENSE: 'Expense',
  SALARY: 'Salary',
  RENT: 'Rent',
};

const METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank',
  EASYPAISA: 'Easypaisa',
  JAZZCASH: 'JazzCash',
};

function today(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function ExpenseForm({ open, onClose }: ExpenseFormProps) {
  const queryClient = useQueryClient();

  const [kind, setKind] = useState<string>('EXPENSE');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(today());
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>('CASH');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!open) return;
    setKind('EXPENSE');
    setCategory('');
    setAmount('');
    setExpenseDate(today());
    setNote('');
    setPaymentMethod('CASH');
    setError(null);
    setFieldErrors({});
  }, [open]);

  const mutation = useMutation({
    mutationFn: async () => {
      const body = {
        kind,
        category: category.trim(),
        amount: Number(amount) || 0,
        expenseDate,
        note: note.trim() || null,
        paymentMethod,
      };
      return apiSendData<Expense>('/expenses', 'POST', body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors);
      } else {
        setError('The expense could not be recorded.');
      }
    },
  });

  const errorFor = (field: string): string | undefined => fieldErrors[field]?.[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record an expense"
      description="The money is spent on the account of the kind and it leaves the account it was paid from."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            disabled={!category.trim() || (Number(amount) || 0) <= 0}
          >
            Save expense
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Kind" htmlFor="expense-kind" required>
            <SelectInput
              id="expense-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              {EXPENSE_KINDS.map((option) => (
                <option key={option} value={option}>
                  {KIND_LABELS[option] ?? option}
                </option>
              ))}
            </SelectInput>
          </Field>

          <Field label="Category" htmlFor="expense-category" required error={errorFor('category')}>
            <TextInput
              id="expense-category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="Electricity"
              error={Boolean(errorFor('category'))}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Amount" htmlFor="expense-amount" required error={errorFor('amount')}>
            <TextInput
              id="expense-amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              error={Boolean(errorFor('amount'))}
            />
          </Field>

          <Field label="Date" htmlFor="expense-date" required error={errorFor('expenseDate')}>
            <TextInput
              id="expense-date"
              type="date"
              value={expenseDate}
              onChange={(event) => setExpenseDate(event.target.value)}
              error={Boolean(errorFor('expenseDate'))}
            />
          </Field>
        </div>

        <Field label="Paid by" htmlFor="expense-method" required error={errorFor('paymentMethod')}>
          <SelectInput
            id="expense-method"
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value)}
            error={Boolean(errorFor('paymentMethod'))}
          >
            {EXPENSE_PAYMENT_METHODS.map((option) => (
              <option key={option} value={option}>
                {METHOD_LABELS[option] ?? option}
              </option>
            ))}
          </SelectInput>
        </Field>

        <Field label="Note" htmlFor="expense-note">
          <TextArea
            id="expense-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Optional notes"
          />
        </Field>
      </div>
    </Modal>
  );
}
