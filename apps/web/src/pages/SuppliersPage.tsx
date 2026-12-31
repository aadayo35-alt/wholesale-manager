/**
 * Suppliers page.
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
import type { Supplier } from '@wholesale/types';

export function SuppliersPage() {
  const { shop, user } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);

  const query = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiGetData<Supplier[]>('/suppliers'),
  });

  const canEdit = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const openCreate = (): void => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (supplier: Supplier): void => {
    setEditing(supplier);
    setFormOpen(true);
  };

  const columns: Column<Supplier>[] = [
    {
      key: 'name',
      header: 'Supplier',
      render: (supplier) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{supplier.name}</p>
          <p className="truncate text-xs text-slate-500">{supplier.code}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (supplier) => <span className="text-slate-600">{supplier.phone ?? '-'}</span>,
    },
    {
      key: 'address',
      header: 'Address',
      render: (supplier) => <span className="text-slate-600">{supplier.address ?? '-'}</span>,
    },
    {
      key: 'balance',
      header: 'Payable',
      render: (supplier) => (
        <span className={supplier.balance > 0 ? 'font-medium text-red-600' : 'text-slate-600'}>
          {formatCurrency(supplier.balance, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'actions',
      header: '',
      render: (supplier) =>
        canEdit ? (
          <div className="flex items-center justify-end gap-1">
            <ActiveToggle
              record={supplier}
              queryKeys={[['suppliers']]}
              path={`/suppliers/${supplier.id}`}
              canEdit={canEdit}
            />
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Pencil className="h-3.5 w-3.5" />}
              onClick={() => openEdit(supplier)}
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
        emptyTitle="No suppliers yet"
        emptyDescription="Suppliers you purchase from will appear here with their payables."
        rowKey={(supplier) => supplier.id}
        toolbar={
          canEdit ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
              Add supplier
            </Button>
          ) : null
        }
        mobileCard={(supplier) => (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-navy-900">{supplier.name}</p>
              <p className="truncate text-xs text-slate-500">{supplier.phone ?? supplier.code}</p>
            </div>
            <p className="shrink-0 text-sm font-semibold text-navy-900">
              {formatCurrency(supplier.balance, shop?.currency)}
            </p>
          </div>
        )}
      />

      <PartyForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        type="supplier"
        party={editing}
      />
    </>
  );
}
