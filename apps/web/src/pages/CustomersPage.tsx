/**
 * Customers page.
 */
import { useQuery } from '@tanstack/react-query';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/data/DataListPage';
import { formatCurrency } from '@/lib/format';
import type { Customer } from '@wholesale/types';

export function CustomersPage() {
  const { shop } = useAuth();

  const query = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiGetData<Customer[]>('/customers'),
  });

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
  ];

  return (
    <DataListPage
      columns={columns}
      rows={query.data}
      isLoading={query.isLoading}
      isError={query.isError}
      onRetry={() => void query.refetch()}
      emptyTitle="No customers yet"
      emptyDescription="Customers you record will appear here with their outstanding balances."
      rowKey={(customer) => customer.id}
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
  );
}
