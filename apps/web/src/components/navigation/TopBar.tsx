/**
 * Top navigation bar.
 *
 * Shows the current page title, the shop identity and the user menu.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, MapPin, Phone, User, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { initialsOf } from '@/lib/format';
import { cn } from '@/lib/cn';
import { buildApiUrl } from '@/lib/apiConfig';
import { Brand } from './Brand';

interface TopBarProps {
  title: string;
  subtitle?: string;
}

/** How often the shop server is asked whether it is alive. */
const SERVER_CHECK_INTERVAL_MS = 15000;

export function TopBar({ title, subtitle }: TopBarProps) {
  const { user, shop, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  // The browser only knows whether the Wi-Fi is up. The shop server can be
  // down even then, so its health is checked separately - otherwise the badge
  // says "Connected" while every page fails to load.
  const [serverUp, setServerUp] = useState<boolean | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // As long as the server has not answered yet the badge keeps the browser
  // state, so it does not flicker between the two texts on every check.
  const connected = online && serverUp !== false;

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const check = async (): Promise<void> => {
      try {
        const response = await fetch(buildApiUrl('/health'), { cache: 'no-store' });
        if (!cancelled) setServerUp(response.ok);
      } catch {
        if (!cancelled) setServerUp(false);
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), SERVER_CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <div className="lg:hidden">
          <Brand shopName={shop?.name ?? null} size="sm" />
        </div>

        <div className="hidden min-w-0 flex-1 lg:block">
          <h1 className="truncate text-lg font-semibold tracking-tight text-navy-900">{title}</h1>
          {subtitle ? <p className="truncate text-xs text-slate-500">{subtitle}</p> : null}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 lg:flex-none">
          <span
            className={cn(
              'hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline-flex',
              connected ? 'bg-green-50 text-green-700' : 'bg-orange-50 text-orange-700',
            )}
            title={connected ? 'Connected to the shop server' : 'No connection to the shop server'}
          >
            {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {connected ? 'Connected' : 'Offline'}
          </span>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">
                {initialsOf(user?.name ?? 'WM')}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block truncate text-xs font-semibold text-navy-900">{user?.name}</span>
                <span className="block truncate text-[10px] uppercase tracking-wide text-slate-500">
                  {user?.role}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 text-slate-400" />
            </button>

            {menuOpen ? (
              <div
                role="menu"
                className="absolute right-0 z-30 mt-2 w-64 animate-fade-in rounded-xl border border-slate-200 bg-white p-2 shadow-card-hover"
              >
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="truncate text-sm font-semibold text-navy-900">{user?.name}</p>
                  <p className="truncate text-xs text-slate-500">{user?.email}</p>
                </div>

                {shop ? (
                  <div className="mt-2 space-y-1.5 rounded-lg border border-slate-100 p-3 text-xs text-slate-600">
                    <p className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>
                        {shop.address}, {shop.city}
                      </span>
                    </p>
                    <p className="flex items-center gap-2">
                      <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>{shop.phone}</span>
                    </p>
                  </div>
                ) : null}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void signOut()}
                  className="mt-2 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-red-50 hover:text-red-700"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="border-t border-slate-100 px-4 py-2 lg:hidden">
        <h1 className="truncate text-base font-semibold tracking-tight text-navy-900">{title}</h1>
        {subtitle ? <p className="truncate text-xs text-slate-500">{subtitle}</p> : null}
      </div>
    </header>
  );
}
