/**
 * Expenses page.
 *
 * Lists the money the shop spent: an expense of the shop, a salary that was
 * paid and the rent. An expense is never deleted - a cancelled expense keeps
 * its row and gets a new entry in the book that undoes the first one.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw } from 'lucide-react';
import { apiGetData, apiSendData, ApiError } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ExpenseForm } from '@/components/forms/ExpenseForm';
import { Modal } from '@/components/ui/Modal';
import { Field, FormErrorBanner, TextArea } from '@/components/ui/Form';
import { formatCurrency, formatDate } from '@/lib/format';
import type { Expense, Paginated } from '@wholesale/types';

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

export function ExpensesPage() {
  const { shop } = useAuth();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Expense | null>(null);

  const canWrite = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const query = useQuery({
    queryKey: ['expenses', search],
    queryFn: () =>
      apiGetData<Paginated<Expense>>('/expenses', {
        page: 1,
        pageSize: 100,
        search: search || undefined,
      }),
  });

  const columns: Column<Expense>[] = [
    {
      key: 'number',
      header: 'Expense',
      render: (expense) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{expense.number}</p>
          <p className="truncate text-xs text-slate-500">{formatDate(expense.expenseDate)}</p>
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      render: (expense) => (
        <Badge tone="info">{KIND_LABELS[expense.kind] ?? expense.kind}</Badge>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (expense) => (
        <div className="min-w-0">
          <p className="truncate text-slate-700">{expense.category}</p>
          {expense.note ? (
            <p className="truncate text-xs text-slate-500">{expense.note}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Paid by',
      render: (expense) => (
        <span className="text-slate-600">{METHOD_LABELS[expense.paymentMethod] ?? expense.paymentMethod}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (expense) => (
        <span className="font-semibold text-navy-900">
          {formatCurrency(expense.amount, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (expense) => (
        <div className="flex justify-end gap-1">
          {expense.status === 'CANCELLED' ? (
            <Badge tone="danger">Cancelled</Badge>
          ) : canWrite ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => setCancelTarget(expense)}
              id={`expense-cancel-${expense.id}`}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      ),
      className: 'text-right',
    },
  ];

  return (
    <div className="space-y-4">
      <DataListPage
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No expenses recorded"
        emptyDescription="The expenses, the salaries and the rent of the shop appear here."
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by number, category or note"
        rowKey={(expense) => expense.id}
        toolbar={
          canWrite ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setFormOpen(true)}>
              New expense
            </Button>
          ) : null
        }
        mobileCard={(expense) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-navy-900">{expense.category}</p>
              <p className="truncate text-xs text-slate-500">
                {expense.number} · {KIND_LABELS[expense.kind] ?? expense.kind} ·{' '}
                {formatDate(expense.expenseDate)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-navy-900">
                {formatCurrency(expense.amount, shop?.currency)}
              </p>
              {expense.status === 'CANCELLED' ? (
                <Badge tone="danger">Cancelled</Badge>
              ) : null}
            </div>
          </div>
        )}
      />

      <ExpenseForm open={formOpen} onClose={() => setFormOpen(false)} />

      <CancelExpenseForm
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        expense={cancelTarget}
      />
    </div>
  );
}

/**
 * Confirms the cancellation of an expense.
 *
 * Nothing is deleted: the expense stays in the book and a new entry undoes
 * the entry of the expense.
 */
function CancelExpenseForm({
  open,
  onClose,
  expense,
}: {
  open: boolean;
  onClose: () => void;
  expense: Expense | null;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      return apiSendData(`/expenses/${expense!.id}/cancel`, 'POST', {
        reason: reason.trim() || null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['expenses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) setError(caught.message);
      else setError('The expense could not be cancelled.');
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cancel expense"
      description={`Expense ${expense?.number ?? ''} is not deleted. A new entry is written in the book that undoes the old one.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} type="button">
            Keep it
          </Button>
          <Button variant="danger" onClick={() => mutation.mutate()} loading={mutation.isPending}>
            Cancel the expense
          </Button>
        </>
      }
    >
      <FormErrorBanner message={error} />

      <Field label="Reason" htmlFor="expense-cancel-reason">
        <TextArea
          id="expense-cancel-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Optional reason"
        />
      </Field>
    </Modal>
  );
}
