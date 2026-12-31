/**
 * Product picker.
 *
 * A searchable dropdown of products that keeps the stock level visible, so the
 * person recording a sale or purchase can pick the right item quickly.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search } from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/cn';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { Paginated, Product } from '@wholesale/types';

interface ProductPickerProps {
  value: string;
  onChange: (productId: string) => void;
  label?: string;
  id?: string;
  error?: boolean;
  disabled?: boolean;
  /** Hide products that are not in stock (used by the sale form). */
  inStockOnly?: boolean;
}

export function ProductPicker({
  value,
  onChange,
  label = 'Product',
  id = 'product-picker',
  error,
  disabled,
  inStockOnly,
}: ProductPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  // The chosen product is kept locally so the label stays correct even after
  // the list is filtered by a search term.
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  // Only the settled search term reaches the API, so typing does not flood
  // the shop server with requests.
  const debouncedSearch = useDebouncedValue(search, 250);

  const query = useQuery({
    queryKey: ['products', 'picker', debouncedSearch],
    queryFn: () =>
      apiGetData<Paginated<Product>>('/products', {
        page: 1,
        pageSize: 200,
        search: debouncedSearch || undefined,
      }),
    enabled: open,
  });

  const products = useMemo(() => {
    const items = query.data?.items ?? [];
    return inStockOnly ? items.filter((product) => product.stockQuantity > 0) : items;
  }, [query.data, inStockOnly]);

  // When the catalogue is larger than the list that was loaded, the person
  // has to type to narrow it down - otherwise a product would be missing
  // without any hint about it.
  const listIsTruncated = (query.data?.total ?? 0) > (query.data?.items.length ?? 0);

  const selected = products.find((product) => product.id === value);
  const label_ = selected ? `${selected.name} (${selected.sku})` : selectedLabel;
  // While the debounce is still pending the list shows the previous result,
  // so it is dimmed to make it clear the list is about to change.
  const isSettling = search !== debouncedSearch;

  return (
    <div className="relative w-full">
      <label className="label" htmlFor={id}>
        {label}
      </label>

      <button
        type="button"
        id={id}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'input flex items-center justify-between gap-2 text-left',
          error && 'border-red-400',
          disabled && 'cursor-not-allowed bg-slate-50',
        )}
      >
        <span className={cn('truncate', !label_ && 'text-slate-400')}>
          {label_ ?? 'Select a product'}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-label="Close product list"
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="border-b border-slate-100 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className="input pl-9"
                  placeholder="Search products..."
                  value={search}
                  autoFocus
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>

            <ul className={cn('max-h-64 overflow-y-auto', isSettling && 'opacity-60')}>
              {query.isLoading ? (
                <li className="px-3 py-3 text-sm text-slate-500">Loading products...</li>
              ) : products.length === 0 ? (
                <li className="px-3 py-3 text-sm text-slate-500">No products found</li>
              ) : (
                products.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onChange(product.id);
                        setSelectedLabel(`${product.name} (${product.sku})`);
                        setOpen(false);
                        setSearch('');
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-slate-50',
                        product.id === value && 'bg-navy-50',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-navy-900">
                          {product.name}
                        </span>
                        <span className="block truncate text-xs text-slate-500">{product.sku}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xs font-medium text-slate-700">
                          {formatNumber(product.stockQuantity)} {product.unit.toLowerCase()}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {product.salePrice.toFixed(0)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>

            {listIsTruncated ? (
              <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
                {query.data?.total} products match. Type to narrow the list down.
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
