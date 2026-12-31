/**
 * Low stock alerts list.
 */
import { AlertTriangle, Package } from 'lucide-react';
import { EmptyState } from '@/components/ui/States';
import { formatNumber } from '@/lib/format';
import type { LowStockItem } from '@wholesale/types';

export function LowStockAlerts({ items }: { items: LowStockItem[] }) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Package className="h-6 w-6" />}
        title="Stock levels are healthy"
        description="No product is at or below its reorder level right now."
      />
    );
  }

  return (
    <ul className="divide-y divide-slate-100">
      {items.map((item) => {
        const threshold = item.reorderLevel > 0 ? item.reorderLevel : 10;
        const severity = item.stockQuantity === 0 ? 'out' : item.stockQuantity <= threshold / 2 ? 'low' : 'watch';

        return (
          <li key={item.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <span
              className={
                severity === 'out'
                  ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600'
                  : severity === 'low'
                    ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600'
                    : 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500'
              }
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-navy-900">{item.name}</p>
              <p className="truncate text-xs text-slate-500">
                {item.sku}
                {item.categoryName ? ` · ${item.categoryName}` : ''}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p
                className={
                  severity === 'out'
                    ? 'text-sm font-semibold text-red-600'
                    : severity === 'low'
                      ? 'text-sm font-semibold text-orange-600'
                      : 'text-sm font-semibold text-navy-900'
                }
              >
                {formatNumber(item.stockQuantity)} {item.unit.toLowerCase()}
              </p>
              <p className="text-[11px] text-slate-400">Reorder at {formatNumber(threshold)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
