/**
 * Authenticated application shell: fixed sidebar + top bar + responsive
 * content area with mobile bottom navigation.
 */
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/navigation/Sidebar';
import { TopBar } from '@/components/navigation/TopBar';
import { MobileNavigation } from '@/components/navigation/MobileNavigation';
import { useAuth } from '@/contexts/AuthContext';
import { useRealtimeUpdates } from '@/hooks/useRealtimeUpdates';

const TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/products': 'Products',
  '/sales': 'Sales',
  '/purchases': 'Purchases',
  '/inventory': 'Inventory',
  '/customers': 'Customers',
  '/suppliers': 'Suppliers',
  '/payments': 'Payments',
  '/ledger': 'Ledger',
  '/reports': 'Reports',
  '/expenses': 'Expenses',
  '/settings': 'Settings',
};

export function AppLayout() {
  const { shop } = useAuth();
  const location = useLocation();
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useRealtimeUpdates();

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const title = TITLES[location.pathname] ?? 'Wholesale Manager';

  return (
    <div className="flex min-h-screen bg-slate-100">
      <Sidebar shopName={shop?.name ?? null} className="hidden w-68 shrink-0 lg:flex" />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={title}
          subtitle={shop ? `${shop.name} · ${shop.city}` : undefined}
        />

        {!isOnline ? (
          <div className="bg-orange-500 px-4 py-2 text-center text-xs font-medium text-white sm:px-6">
            No connection to the shop server. Showing the last loaded data.
          </div>
        ) : null}

        <main className="flex-1 px-4 pb-24 pt-4 sm:px-6 sm:pt-6 lg:pb-8">
          <Outlet />
        </main>
      </div>

      <MobileNavigation shopName={shop?.name ?? null} />
    </div>
  );
}
