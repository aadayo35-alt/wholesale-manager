/**
 * Inventory page - stock levels per product.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/data/DataListPage';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { StockAdjustmentForm } from '@/components/forms/StockAdjustmentForm';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { Paginated, Product } from '@wholesale/types';

function stockState(product: Product): { tone: 'success' | 'warning' | 'danger'; label: string } {
  const threshold = product.reorderLevel || 10;
  if (product.stockQuantity === 0) return { tone: 'danger', label: 'Out of stock' };
  if (product.stockQuantity <= threshold) return { tone: 'warning', label: 'Low stock' };
  return { tone: 'success', label: 'In stock' };
}

export function InventoryPage() {
  const { shop, user } = useAuth();
  const [adjustOpen, setAdjustOpen] = useState(false);

  const query = useQuery({
    queryKey: ['inventory', 'products'],
    queryFn: () => apiGetData<Paginated<Product>>('/products', { page: 1, pageSize: 100 }),
  });

  const canAdjust =
    user?.role === 'OWNER' || user?.role === 'MANAGER' || user?.role === 'STOCK_MANAGER';

  const columns: Column<Product>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (product) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{product.name}</p>
          <p className="truncate text-xs text-slate-500">
            {product.sku} · {product.categoryName ?? 'Uncategorised'}
          </p>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'On hand',
      render: (product) => (
        <span className="font-medium text-navy-900">
          {formatNumber(product.stockQuantity)} {product.unit.toLowerCase()}
        </span>
      ),
    },
    {
      key: 'reorder',
      header: 'Reorder at',
      render: (product) => (
        <span className="text-slate-600">{formatNumber(product.reorderLevel || 10)}</span>
      ),
    },
    {
      key: 'state',
      header: 'Status',
      render: (product) => {
        const state = stockState(product);
        return <Badge tone={state.tone}>{state.label}</Badge>;
      },
    },
    {
      key: 'value',
      header: 'Stock value',
      render: (product) => (
        <span className="font-medium text-navy-900">
          {formatCurrency(product.stockQuantity * product.salePrice, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
  ];

  return (
    <>
      <DataListPage
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={() => void query.refetch()}
        emptyTitle="No stock to show"
        emptyDescription="Stock levels appear here once products are added to the catalogue."
        rowKey={(product) => product.id}
        toolbar={
          canAdjust ? (
            <Button
              leftIcon={<SlidersHorizontal className="h-4 w-4" />}
              onClick={() => setAdjustOpen(true)}
            >
              Adjust stock
            </Button>
          ) : null
        }
        mobileCard={(product) => {
          const state = stockState(product);
          return (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-navy-900">{product.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {formatNumber(product.stockQuantity)} {product.unit.toLowerCase()} ·{' '}
                  {formatCurrency(product.stockQuantity * product.salePrice, shop?.currency)}
                </p>
              </div>
              <Badge tone={state.tone}>{state.label}</Badge>
            </div>
          );
        }}
      />

      <StockAdjustmentForm open={adjustOpen} onClose={() => setAdjustOpen(false)} />
    </>
  );
}
