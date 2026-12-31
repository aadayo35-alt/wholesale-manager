/**
 * Inventory page - the stock of the shop.
 *
 * The value of the stock is shown at the purchase price, because that is the
 * money the shop has tied up in it. The value at the sale price is shown next
 * to it, so the shop can see the profit that is waiting.
 *
 * Every figure comes from the API, which reads it from the database.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Boxes, Coins, SlidersHorizontal, TrendingUp } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { DataListPage, type Column } from '@/components/lists/DataListPage';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { StockAdjustmentForm } from '@/components/forms/StockAdjustmentForm';
import { formatCurrency, formatNumber } from '@/lib/format';
import type {
  Category,
  InventoryItem,
  InventorySummary,
  Paginated,
  StockState,
} from '@wholesale/types';

const PAGE_SIZE = 25;

function stockState(state: StockState): { tone: 'success' | 'warning' | 'danger'; label: string } {
  if (state === 'OUT') return { tone: 'danger', label: 'Out of stock' };
  if (state === 'LOW') return { tone: 'warning', label: 'Low stock' };
  return { tone: 'success', label: 'In stock' };
}

export function InventoryPage() {
  const { shop, user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [categoryId, setCategoryId] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiGetData<Category[]>('/categories'),
  });

  const query = useQuery({
    queryKey: ['inventory', search, page, categoryId, lowStockOnly],
    queryFn: () =>
      apiGetData<Paginated<InventoryItem>>('/inventory', {
        page,
        pageSize: PAGE_SIZE,
        search: search || undefined,
        categoryId: categoryId || undefined,
        lowStockOnly: lowStockOnly ? true : undefined,
      }),
  });

  // The totals always cover every product, also when the list is filtered.
  const summaryQuery = useQuery({
    queryKey: ['inventory', 'summary'],
    queryFn: () => apiGetData<InventorySummary>('/inventory/summary'),
    refetchInterval: 60_000,
  });

  // A new search, a new category or a new filter always starts at page one.
  useEffect(() => {
    setPage(1);
  }, [search, categoryId, lowStockOnly]);

  const canAdjust =
    user?.role === 'OWNER' || user?.role === 'MANAGER' || user?.role === 'STOCK_MANAGER';

  const columns: Column<InventoryItem>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (item) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-navy-900">{item.name}</p>
          <p className="truncate text-xs text-slate-500">
            {item.sku} · {item.categoryName ?? 'Uncategorised'}
          </p>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'On hand',
      render: (item) => (
        <span className="font-medium text-navy-900">
          {formatNumber(item.stockQuantity)} {item.unit.toLowerCase()}
        </span>
      ),
    },
    {
      key: 'reorder',
      header: 'Reorder at',
      render: (item) => (
        <span className="text-slate-600">{formatNumber(item.reorderLevel)}</span>
      ),
    },
    {
      key: 'cost',
      header: 'Cost price',
      render: (item) => (
        <span className="text-slate-600">{formatCurrency(item.purchasePrice, shop?.currency)}</span>
      ),
      className: 'text-right',
    },
    {
      key: 'costValue',
      header: 'Stock value',
      render: (item) => (
        <span className="font-medium text-navy-900">
          {formatCurrency(item.costValue, shop?.currency)}
        </span>
      ),
      className: 'text-right',
    },
    {
      key: 'state',
      header: 'Status',
      render: (item) => {
        const state = stockState(item.state);
        return <Badge tone={state.tone}>{state.label}</Badge>;
      },
    },
  ];

  const summary = summaryQuery.data;

  return (
    <div className="space-y-4">
      {/* The totals of the whole stock */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardBody className="flex items-center gap-3 p-3 sm:p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-navy-700">
              <Boxes className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Products</p>
              <p className="truncate text-lg font-semibold text-navy-900">
                {summary ? formatNumber(summary.productCount) : '-'}
              </p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex items-center gap-3 p-3 sm:p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Coins className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Value at cost</p>
              <p className="truncate text-lg font-semibold text-navy-900">
                {summary ? formatCurrency(summary.totalCostValue, shop?.currency) : '-'}
              </p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex items-center gap-3 p-3 sm:p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <TrendingUp className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Value at sale price</p>
              <p className="truncate text-lg font-semibold text-navy-900">
                {summary ? formatCurrency(summary.totalRetailValue, shop?.currency) : '-'}
              </p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="flex items-center gap-3 p-3 sm:p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Needs attention</p>
              <p className="truncate text-lg font-semibold text-navy-900">
                {summary ? formatNumber(summary.lowStockCount + summary.outOfStockCount) : '-'}
              </p>
            </div>
          </CardBody>
        </Card>
      </div>

      <DataListPage
        columns={columns}
        rows={query.data?.items}
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle={
          lowStockOnly ? 'No product is low on stock' : 'No stock to show'
        }
        emptyDescription={
          lowStockOnly
            ? 'Every product is above its reorder level.'
            : 'Stock levels appear here once products are added to the catalogue.'
        }
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name or SKU"
        rowKey={(item) => item.id}
        page={page}
        pageSize={PAGE_SIZE}
        totalPages={query.data?.totalPages}
        total={query.data?.total}
        onPageChange={setPage}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="input w-auto min-w-[9rem] text-sm"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {(categoriesQuery.data ?? [])
                .filter((category) => category.isActive)
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
            </select>

            <Button
              variant={lowStockOnly ? 'primary' : 'secondary'}
              size="sm"
              leftIcon={<AlertTriangle className="h-3.5 w-3.5" />}
              onClick={() => setLowStockOnly((current) => !current)}
            >
              Low stock only
            </Button>

            {canAdjust ? (
              <Button
                leftIcon={<SlidersHorizontal className="h-4 w-4" />}
                onClick={() => setAdjustOpen(true)}
              >
                Adjust stock
              </Button>
            ) : null}
          </div>
        }
        mobileCard={(item) => {
          const state = stockState(item.state);
          return (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-navy-900">{item.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {formatNumber(item.stockQuantity)} {item.unit.toLowerCase()} ·{' '}
                  {formatCurrency(item.costValue, shop?.currency)}
                </p>
              </div>
              <Badge tone={state.tone}>{state.label}</Badge>
            </div>
          );
        }}
      />

      <StockAdjustmentForm open={adjustOpen} onClose={() => setAdjustOpen(false)} />
    </div>
  );
}
