/**
 * Products page.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { ActiveToggle } from '@/components/data/ActiveToggle';
import { DataListPage, type Column } from '@/components/data/DataListPage';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProductForm } from '@/components/forms/ProductForm';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { Paginated, Product } from '@wholesale/types';

export function ProductsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  const productsQuery = useQuery({
    queryKey: ['products', search],
    queryFn: () =>
      apiGetData<Paginated<Product>>('/products', { page: 1, pageSize: 50, search: search || undefined }),
  });

  const canEdit = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const openCreate = (): void => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (product: Product): void => {
    setEditing(product);
    setFormOpen(true);
  };

  const columns: Column<Product>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (product) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{product.name}</p>
          <p className="truncate text-xs text-slate-500">{product.sku}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (product) => (
        <span className="text-slate-600">{product.categoryName ?? 'Uncategorised'}</span>
      ),
    },
    {
      key: 'stock',
      header: 'Stock',
      render: (product) => (
        <span
          className={
            product.stockQuantity <= (product.reorderLevel || 10)
              ? 'font-medium text-orange-600'
              : 'text-slate-600'
          }
        >
          {formatNumber(product.stockQuantity)} {product.unit.toLowerCase()}
        </span>
      ),
    },
    {
      key: 'salePrice',
      header: 'Sale price',
      render: (product) => (
        <span className="font-medium text-navy-900">{formatCurrency(product.salePrice)}</span>
      ),
      className: 'text-right',
    },
    {
      key: 'status',
      header: 'Status',
      render: (product) => (
        <Badge tone={product.isActive ? 'success' : 'neutral'}>
          {product.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (product) =>
        canEdit ? (
          <div className="flex items-center justify-end gap-1">
            <ActiveToggle
              record={product}
              queryKeys={[['products'], ['inventory']]}
              path={`/products/${product.id}`}
              canEdit={canEdit}
            />
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Pencil className="h-3.5 w-3.5" />}
              onClick={() => openEdit(product)}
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
      rows={productsQuery.data?.items}
      isLoading={productsQuery.isLoading}
      isError={productsQuery.isError}
      onRetry={() => void productsQuery.refetch()}
      emptyTitle="No products yet"
      emptyDescription="Add your first product to start tracking stock and sales."
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search by name or SKU"
      rowKey={(product) => product.id}
      toolbar={
        canEdit ? (
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
            Add product
          </Button>
        ) : null
      }
      mobileCard={(product) => (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-navy-900">{product.name}</p>
            <p className="truncate text-xs text-slate-500">
              {product.sku} · {product.categoryName ?? 'Uncategorised'}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-sm font-semibold text-navy-900">{formatCurrency(product.salePrice)}</p>
            <p className="text-xs text-slate-500">
              {formatNumber(product.stockQuantity)} {product.unit.toLowerCase()}
            </p>
          </div>
        </div>
      )}
      />

      <ProductForm open={formOpen} onClose={() => setFormOpen(false)} product={editing} />
    </>
  );
}
