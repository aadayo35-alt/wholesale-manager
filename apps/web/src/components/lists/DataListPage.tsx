/**
 * Generic list page used by the catalogue, sales, purchases and party screens.
 *
 * Keeps the loading / empty / error states consistent across the app.
 *
 * The search box is debounced: the text appears immediately while typing, but
 * the query that reaches the API only changes once the user pauses. Without
 * this, every keystroke would send a request to the shop server.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { Skeleton } from '@/components/ui/Skeleton';
import { messageOfError } from '@/lib/errorMessage';
import { Pagination } from './Pagination';

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Renders the cell content. Returning nothing renders an empty cell. */
  render: (row: T) => ReactNode;
  className?: string;
}

interface DataListPageProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  isLoading: boolean;
  isError: boolean;
  /** The error itself, so the reason of the failure can be shown. */
  error?: unknown;
  onRetry: () => void;
  emptyTitle: string;
  emptyDescription: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  toolbar?: ReactNode;
  rowKey: (row: T) => string;
  mobileCard?: (row: T) => ReactNode;
  /** Debounce delay for the search box, in milliseconds. */
  searchDebounceMs?: number;
  /** The page that is currently shown. */
  page?: number;
  /** How many rows one page holds. */
  pageSize?: number;
  /** How many pages the server has. */
  totalPages?: number;
  /** How many rows the server has in total. */
  total?: number;
  /** Called when another page should be shown. */
  onPageChange?: (page: number) => void;
}

export function DataListPage<T>({
  columns,
  rows,
  isLoading,
  isError,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  toolbar,
  rowKey,
  mobileCard,
  searchDebounceMs = 300,
  page,
  pageSize,
  totalPages,
  total,
  onPageChange,
}: DataListPageProps<T>) {
  const [query, setQuery] = useState(searchValue ?? '');
  const timer = useRef<number | null>(null);

  // Keep the input in step when the page resets the search (for example after
  // a filter is cleared by the caller).
  useEffect(() => {
    setQuery(searchValue ?? '');
  }, [searchValue]);

  // A pending debounce is cancelled when the component unmounts, so no state
  // update happens after the page is left.
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const handleSearch = (value: string): void => {
    // The text in the box changes right away ...
    setQuery(value);
    if (!onSearchChange) return;

    // ... but the query is only sent once typing stops.
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      onSearchChange(value);
    }, searchDebounceMs);
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          {onSearchChange ? (
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="input pl-9"
                placeholder={searchPlaceholder}
                value={query}
                onChange={(event) => handleSearch(event.target.value)}
                aria-label={searchPlaceholder}
                type="search"
              />
            </div>
          ) : (
            <div className="flex-1" />
          )}
          {toolbar}
        </div>

        {isLoading ? (
          <div className="space-y-2 border-t border-slate-100 p-4">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : isError ? (
          <ErrorState message={messageOfError(error)} onRetry={onRetry} />
        ) : (rows?.length ?? 0) === 0 ? (
          <EmptyState title={emptyTitle} description={emptyDescription} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-slate-100 bg-slate-50/60 text-left text-xs uppercase tracking-wide text-slate-500">
                    {columns.map((column) => (
                      <th key={column.key} className={`px-4 py-2.5 font-medium ${column.className ?? ''}`}>
                        {column.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {rows?.map((row) => (
                    <tr key={rowKey(row)} className="hover:bg-slate-50/70">
                      {columns.map((column) => (
                        <td key={column.key} className={`px-4 py-3 ${column.className ?? ''}`}>
                          {column.render(row)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {mobileCard ? (
              <ul className="divide-y divide-slate-100 md:hidden">
                {rows?.map((row) => (
                  <li key={rowKey(row)} className="px-4 py-3">
                    {mobileCard(row)}
                  </li>
                ))}
              </ul>
            ) : null}

            {onPageChange && page !== undefined && totalPages !== undefined ? (
              <Pagination
                page={page}
                pageSize={pageSize ?? rows?.length ?? 25}
                totalPages={totalPages}
                total={total}
                onPageChange={onPageChange}
              />
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
