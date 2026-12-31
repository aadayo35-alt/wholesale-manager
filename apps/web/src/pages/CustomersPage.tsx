/**
 * Customers page.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { ActiveToggle } from '@/components/lists/ActiveToggle';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Button } from '@/components/ui/Button';
import { PartyForm } from '@/components/forms/PartyForm';
import { formatCurrency } from '@/lib/format';
import type { Customer } from '@wholesale/types';

export function CustomersPage() {
  const { shop, user } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);

  const query = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiGetData<Customer[]>('/customers'),
  });

  const canEdit = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const openCreate = (): void => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (customer: Customer): void => {
    setEditing(customer);
    setFormOpen(true);
  };

  const columns: Column<Customer>[] = [
    {
      key: 'name',
      header: 'Customer',
      render: (customer) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{customer.name}</p>
          <p className="truncate text-xs text-slate-500">{customer.code}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (customer) => <span className="text-slate-600">{customer.phone ?? '-'}</span>,
    },
    {
      key: 'address',
      header: 'Address',
      render: (customer) => (
        <span className="text-slate-600">{customer.address ?? '-'}</span>
      ),
    },
    {
      key: 'balance',
      header: 'Outstanding',
      render: (customer) => (
        <span className={customer.balance > 0 ? 'font-medium text-red-600' : 'text-slate-600'}>
          {formatCurrency(customer.balance, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (customer) =>
        canEdit ? (
          <div className="flex items-center justify-end gap-1">
            <ActiveToggle
              record={customer}
              queryKeys={[['customers']]}
              path={`/customers/${customer.id}`}
              canEdit={canEdit}
            />
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Pencil className="h-3.5 w-3.5" />}
              onClick={() => openEdit(customer)}
            >
              Edit
            </Button>
          </div>
        ) : null,
      className: 'text-right',
    },
  ];

  return (
    <>
      <DataListPage
        columns={columns}
        rows={query.data}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No customers yet"
        emptyDescription="Customers you record will appear here with their outstanding balances."
        rowKey={(customer) => customer.id}
        toolbar={
          canEdit ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Add customer
            </Button>
          ) : null
        }
        mobileCard={(customer) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-navy-900">{customer.name}</p>
              <p className="truncate text-xs text-slate-500">{customer.phone ?? customer.code}</p>
            </div>
            <p className="shrink-0 text-sm font-semibold text-navy-900">
              {formatCurrency(customer.balance, shop?.currency)}
            </p>
          </div>
        )}
      />

      <PartyForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        type="customer"
        party={editing}
      />
    </>
  );
}
