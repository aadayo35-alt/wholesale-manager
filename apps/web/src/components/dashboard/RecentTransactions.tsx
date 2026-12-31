/**
 * Recent transactions table (responsive: table on desktop, cards on mobile).
 */
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Badge, paymentStatusTone } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/States';
import { formatCurrency, formatRelativeTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { RecentTransaction } from '@wholesale/types';

interface RecentTransactionsProps {
  transactions: RecentTransaction[];
  currency: string;
}

export function RecentTransactions({ transactions, currency }: RecentTransactionsProps) {
  if (transactions.length === 0) {
    return (
      <EmptyState
        title="No transactions yet"
        description="Sales and purchases you record will appear here, newest first."
      />
    );
  }

  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-5 py-2.5 font-medium">Reference</th>
              <th className="px-5 py-2.5 font-medium">Type</th>
              <th className="px-5 py-2.5 font-medium">Party</th>
              <th className="px-5 py-2.5 font-medium">Status</th>
              <th className="px-5 py-2.5 text-right font-medium">Amount</th>
              <th className="px-5 py-2.5 text-right font-medium">When</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {transactions.map((transaction) => (
              <tr key={transaction.id} className="hover:bg-slate-50/70">
                <td className="whitespace-nowrap px-5 py-3 font-medium text-navy-900">
                  {transaction.reference}
                </td>
                <td className="whitespace-nowrap px-5 py-3">
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                    {transaction.type === 'SALE' ? (
                      <ArrowUpRight className="h-3.5 w-3.5 text-green-600" />
                    ) : (
                      <ArrowDownLeft className="h-3.5 w-3.5 text-orange-600" />
                    )}
                    {transaction.type === 'SALE' ? 'Sale' : 'Purchase'}
                  </span>
                </td>
                <td className="px-5 py-3 text-slate-600">{transaction.partyName ?? 'Walk-in'}</td>
                <td className="px-5 py-3">
                  <Badge tone={paymentStatusTone(transaction.status)}>{transaction.status}</Badge>
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-right font-medium text-navy-900">
                  {formatCurrency(transaction.total, currency)}
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-right text-xs text-slate-500">
                  {formatRelativeTime(transaction.createdAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-slate-100 md:hidden">
        {transactions.map((transaction) => (
          <li key={transaction.id} className="flex items-center gap-3 px-4 py-3">
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                transaction.type === 'SALE'
                  ? 'bg-green-50 text-green-600'
                  : 'bg-orange-50 text-orange-600',
              )}
            >
              {transaction.type === 'SALE' ? (
                <ArrowUpRight className="h-4 w-4" />
              ) : (
                <ArrowDownLeft className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-navy-900">{transaction.reference}</p>
              <p className="truncate text-xs text-slate-500">
                {transaction.partyName ?? 'Walk-in'} · {formatRelativeTime(transaction.createdAt)}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-sm font-semibold text-navy-900">
                {formatCurrency(transaction.total, currency)}
              </p>
              <Badge tone={paymentStatusTone(transaction.status)} className="mt-0.5">
                {transaction.status}
              </Badge>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
