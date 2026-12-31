/**
 * Dashboard statistic card.
 */
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatCurrency, formatNumber } from '@/lib/format';
import type { DashboardStat } from '@wholesale/types';

const TONES = {
  navy: { bg: 'bg-navy-50', text: 'text-navy-700', accent: 'bg-navy-900' },
  green: { bg: 'bg-green-50', text: 'text-green-700', accent: 'bg-green-600' },
  orange: { bg: 'bg-orange-50', text: 'text-orange-700', accent: 'bg-orange-500' },
  red: { bg: 'bg-red-50', text: 'text-red-700', accent: 'bg-red-600' },
  slate: { bg: 'bg-slate-100', text: 'text-slate-700', accent: 'bg-slate-500' },
} as const;

export type StatTone = keyof typeof TONES;

interface StatCardProps {
  stat: DashboardStat;
  icon: LucideIcon;
  tone?: StatTone;
}

export function StatCard({ stat, icon: Icon, tone = 'navy' }: StatCardProps) {
  const palette = TONES[tone];
  const formatted =
    stat.format === 'currency' ? formatCurrency(stat.value) : formatNumber(stat.value);

  return (
    <article className="card flex items-start gap-4 p-4 transition-shadow hover:shadow-card-hover sm:p-5">
      <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', palette.bg, palette.text)}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium uppercase tracking-wide text-slate-500">
          {stat.label}
        </p>
        <p className="mt-1 truncate text-xl font-semibold tracking-tight text-navy-900 sm:text-2xl">
          {formatted}
        </p>
        {stat.hint ? (
          <p className="mt-1 text-[11px] leading-snug text-slate-400">{stat.hint}</p>
        ) : null}
      </div>
      <span className={cn('mt-1 h-1 w-8 shrink-0 rounded-full', palette.accent)} aria-hidden="true" />
    </article>
  );
}
