/**
 * Mobile bottom navigation (touch friendly) plus the slide-in drawer used on
 * small screens.
 */
import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { NAVIGATION } from '@wholesale/constants';
import { cn } from '@/lib/cn';
import { getNavigationIcon } from './iconRegistry';
import { Brand } from './Brand';
import { Sidebar } from './Sidebar';

/**
 * Items shown in the bottom bar on phones.
 *
 * The bar renders "More" plus these items, so the total must stay at five
 * columns to avoid wrapping on narrow screens.
 */
const BOTTOM_BAR_KEYS = ['dashboard', 'products', 'sales', 'inventory'];

export function MobileNavigation({ shopName }: { shopName: string | null }) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close the drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Prevent background scrolling while the drawer is open.
  useEffect(() => {
    document.body.style.overflow = drawerOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  const bottomItems = NAVIGATION.filter((item) => BOTTOM_BAR_KEYS.includes(item.key));

  return (
    <>
      {/* Drawer for small screens */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-navy-950/50"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-navy-900 shadow-2xl">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-5">
              <Brand shopName={shopName} inverted size="sm" />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-2 text-navy-200 hover:bg-white/10 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <Sidebar shopName={shopName} onNavigate={() => setDrawerOpen(false)} className="min-h-0 flex-1" />
          </div>
        </div>
      ) : null}

      {/* Bottom bar */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white shadow-[0_-1px_3px_rgba(15,42,74,0.08)] lg:hidden">
        <ul className="grid grid-cols-5">
          <li>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex w-full flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium text-slate-500"
            >
              <Menu className="h-5 w-5" />
              <span>More</span>
            </button>
          </li>
          {bottomItems.map((item) => {
            const Icon = getNavigationIcon(item.icon);
            return (
              <li key={item.key}>
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  className={({ isActive }) =>
                    cn(
                      'flex w-full flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium',
                      isActive ? 'text-navy-900' : 'text-slate-500',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={cn('h-5 w-5', isActive && 'text-navy-900')} />
                      <span className="truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
