/**
 * Application logo / wordmark.
 *
 * The shop name is supplied by the API (shop configuration), so the branding
 * adapts to every installation without code changes.
 */
import { cn } from '@/lib/cn';
import { APP_NAME } from '@wholesale/constants';

interface BrandProps {
  shopName?: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}

export function Brand({ shopName, className, size = 'md', inverted = false }: BrandProps) {
  const sizes = {
    sm: { mark: 'h-8 w-8 text-sm', title: 'text-sm', subtitle: 'text-[10px]' },
    md: { mark: 'h-10 w-10 text-base', title: 'text-base', subtitle: 'text-[11px]' },
    lg: { mark: 'h-14 w-14 text-xl', title: 'text-xl', subtitle: 'text-xs' },
  }[size];

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div
        className={cn(
          'flex shrink-0 items-center justify-center rounded-xl font-bold',
          sizes.mark,
          inverted ? 'bg-white/10 text-white ring-1 ring-white/20' : 'bg-navy-900 text-white',
        )}
      >
        WM
      </div>
      <div className="min-w-0 flex-1">
        <p className={cn('truncate font-semibold leading-tight', sizes.title, inverted ? 'text-white' : 'text-navy-900')}>
          {shopName ?? APP_NAME}
        </p>
        {/* The product name is only shown as a subtitle when a shop name is
            already displayed, so the two never read the same twice. */}
        {shopName ? (
          <p
            className={cn(
              'truncate leading-tight',
              sizes.subtitle,
              inverted ? 'text-navy-200' : 'text-slate-500',
            )}
          >
            {APP_NAME}
          </p>
        ) : null}
      </div>
    </div>
  );
}
