/**
 * Seven-day sales trend chart.
 *
 * Implemented with plain SVG so the app has no chart library dependency and
 * keeps the offline bundle small.
 */
import { formatCurrency } from '@/lib/format';

interface SalesTrendProps {
  data: { date: string; total: number }[];
  currency: string;
}

export function SalesTrend({ data, currency }: SalesTrendProps) {
  if (data.length === 0) {
    return null;
  }

  const width = 640;
  const height = 180;
  const padding = { top: 16, right: 12, bottom: 26, left: 12 };

  const max = Math.max(...data.map((point) => point.total), 1);
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const points = data.map((point, index) => {
    const x = padding.left + (index / Math.max(data.length - 1, 1)) * innerWidth;
    const y = padding.top + innerHeight - (point.total / max) * innerHeight;
    return { ...point, x, y };
  });

  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1]?.x.toFixed(1) ?? 0} ${
    padding.top + innerHeight
  } L ${points[0]?.x.toFixed(1) ?? 0} ${padding.top + innerHeight} Z`;

  const hasSales = data.some((point) => point.total > 0);

  return (
    <div className="px-4 pb-4 pt-2 sm:px-5">
      {hasSales ? (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Sales over the last seven days">
          <defs>
            <linearGradient id="salesGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#275388" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#275388" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((ratio) => (
            <line
              key={ratio}
              x1={padding.left}
              x2={width - padding.right}
              y1={padding.top + innerHeight * ratio}
              y2={padding.top + innerHeight * ratio}
              stroke="#E2E8F0"
              strokeWidth="1"
            />
          ))}

          <path d={areaPath} fill="url(#salesGradient)" />
          <path d={linePath} fill="none" stroke="#1F446E" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />

          {points.map((point) => (
            <g key={point.date}>
              <circle cx={point.x} cy={point.y} r="3.5" fill="#fff" stroke="#1F446E" strokeWidth="2" />
              <text
                x={point.x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[10px]"
              >
                {new Date(point.date).toLocaleDateString('en-PK', { weekday: 'short' })}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50">
          <p className="text-sm text-slate-500">No sales recorded in the last seven days.</p>
        </div>
      )}

      {hasSales ? (
        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
          <span>7-day sales</span>
          <span className="font-medium text-navy-900">
            Total {formatCurrency(data.reduce((sum, point) => sum + point.total, 0), currency)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
