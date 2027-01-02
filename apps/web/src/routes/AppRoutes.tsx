/**
 * Application routes.
 *
 * Every screen is loaded on demand. The initial bundle therefore only carries
 * the shell and the login page, and a phone on the shop Wi-Fi downloads the
 * screen it actually opens instead of the whole application.
 *
 * While a chunk is downloading a skeleton is shown, so the app never shows a
 * blank screen.
 */
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { AppLayout } from '@/layouts/AppLayout';
import { LoginPage } from '@/pages/LoginPage';
import { PageSkeleton } from '@/components/ui/Skeleton';

const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
);
const ProductsPage = lazy(() =>
  import('@/pages/ProductsPage').then((module) => ({ default: module.ProductsPage })),
);
const SalesPage = lazy(() =>
  import('@/pages/SalesPage').then((module) => ({ default: module.SalesPage })),
);
const PurchasesPage = lazy(() =>
  import('@/pages/PurchasesPage').then((module) => ({ default: module.PurchasesPage })),
);
const InventoryPage = lazy(() =>
  import('@/pages/InventoryPage').then((module) => ({ default: module.InventoryPage })),
);
const CustomersPage = lazy(() =>
  import('@/pages/CustomersPage').then((module) => ({ default: module.CustomersPage })),
);
const SuppliersPage = lazy(() =>
  import('@/pages/SuppliersPage').then((module) => ({ default: module.SuppliersPage })),
);
const PaymentsPage = lazy(() =>
  import('@/pages/PaymentsPage').then((module) => ({ default: module.PaymentsPage })),
);
const LedgerPage = lazy(() =>
  import('@/pages/LedgerPage').then((module) => ({ default: module.LedgerPage })),
);
const ReportsPage = lazy(() =>
  import('@/pages/ReportsPage').then((module) => ({ default: module.ReportsPage })),
);
const ExpensesPage = lazy(() =>
  import('@/pages/ExpensesPage').then((module) => ({ default: module.ExpensesPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
);

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route
          index
          element={
            <Suspense fallback={<PageSkeleton />}>
              <DashboardPage />
            </Suspense>
          }
        />
        {(
          [
            ['products', ProductsPage],
            ['sales', SalesPage],
            ['purchases', PurchasesPage],
            ['inventory', InventoryPage],
            ['customers', CustomersPage],
            ['suppliers', SuppliersPage],
            ['payments', PaymentsPage],
            ['ledger', LedgerPage],
            ['expenses', ExpensesPage],
            ['reports', ReportsPage],
            ['settings', SettingsPage],
          ] as const
        ).map(([path, Page]) => (
          <Route
            key={path}
            path={path}
            element={
              <Suspense fallback={<PageSkeleton />}>
                <Page />
              </Suspense>
            }
          />
        ))}
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
