/**
 * Dashboard page.
 *
 * All figures come from the API and are computed from live database records.
 * When the installation has no records yet the dashboard shows an explicit
 * empty state - never placeholder numbers presented as real figures.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Coins,
  HandCoins,
  Package,
  ShoppingCart,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { apiGetData } from '@/lib/apiClient';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/States';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { StatCard, type StatTone } from '@/components/dashboard/StatCard';
import { RecentTransactions } from '@/components/dashboard/RecentTransactions';
import { LowStockAlerts } from '@/components/dashboard/LowStockAlerts';
import { SalesTrend } from '@/components/dashboard/SalesTrend';
import { SaleForm } from '@/components/forms/SaleForm';
import { PurchaseForm } from '@/components/forms/PurchaseForm';
import { PaymentForm } from '@/components/forms/PaymentForm';
import { formatDateTime } from '@/lib/format';
import type { DashboardSummary } from '@wholesale/types';

const STAT_ICONS: Record<string, { icon: typeof Package; tone: StatTone }> = {
  totalProducts: { icon: Package, tone: 'navy' },
  todaySales: { icon: ShoppingCart, tone: 'green' },
  todayPurchases: { icon: Truck, tone: 'orange' },
  customerReceivables: { icon: HandCoins, tone: 'red' },
  supplierPayables: { icon: Wallet, tone: 'navy' },
  totalStockValue: { icon: Coins, tone: 'slate' },
  potentialProfit: { icon: TrendingUp, tone: 'green' },
};

export function DashboardPage() {
  const { shop, user } = useAuth();
  const currency = shop?.currency ?? 'PKR';

  const [saleOpen, setSaleOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const query = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () => apiGetData<DashboardSummary>('/dashboard/summary'),
    refetchInterval: 60_000,
  });

  const stats = useMemo(() => query.data?.stats ?? [], [query.data]);

  if (query.isLoading) {
    return <DashboardSkeleton />;
  }

  if (query.isError) {
    return (
      <Card>
        <ErrorState
          title="The dashboard could not be loaded"
          message="Make sure the Wholesale Manager server is running on the main computer and that this device is connected to the shop Wi-Fi."
          onRetry={() => void query.refetch()}
        />
      </Card>
    );
  }

  const data = query.data;
  if (!data) return null;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Welcome banner */}
      <div className="card flex flex-col gap-3 bg-gradient-to-r from-navy-900 to-navy-700 p-4 text-white sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wider text-navy-200">Welcome back</p>
          <h2 className="mt-0.5 truncate text-lg font-semibold sm:text-xl">{shop?.name ?? 'Wholesale Manager'}</h2>
          <p className="mt-1 truncate text-xs text-navy-200">
            {shop ? `${shop.address}, ${shop.city}` : 'Local shop installation'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-xs">
          <TrendingUp className="h-4 w-4" />
          <span>Updated {formatDateTime(data.generatedAt)}</span>
        </div>
      </div>

      {/* The three things a shop does all day, one tap away */}
      {user ? (
        <Card>
          <CardBody className="flex flex-wrap gap-2 p-3 sm:p-4">
            <Button leftIcon={<ShoppingCart className="h-4 w-4" />} onClick={() => setSaleOpen(true)}>
              New sale
            </Button>
            <Button
              variant="secondary"
              leftIcon={<Truck className="h-4 w-4" />}
              onClick={() => setPurchaseOpen(true)}
            >
              New purchase
            </Button>
            <Button
              variant="secondary"
              leftIcon={<HandCoins className="h-4 w-4" />}
              onClick={() => setPaymentOpen(true)}
            >
              Record payment
            </Button>
          </CardBody>
        </Card>
      ) : null}

      {/* Statistics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map((stat) => {
          const config = STAT_ICONS[stat.key] ?? { icon: Boxes, tone: 'navy' as StatTone };
          return <StatCard key={stat.key} stat={stat} icon={config.icon} tone={config.tone} />;
        })}
      </div>

      {/* Trend + low stock */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 xl:gap-6">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Sales trend"
            description="Completed sales over the last seven days"
          />
          <SalesTrend data={data.salesTrend} currency={currency} />
        </Card>

        <Card>
          <CardHeader
            title="Low stock alerts"
            description="Products at or below their reorder level"
          />
          <LowStockAlerts items={data.lowStockItems} />
        </Card>
      </div>

      {/* Recent transactions */}
      <Card>
        <CardHeader
          title="Recent transactions"
          description={
            data.hasLiveData
              ? 'Latest sales and purchases recorded in the database'
              : 'Nothing recorded yet'
          }
          actions={
            <div className="hidden items-center gap-3 text-xs text-slate-500 sm:flex">
              <span className="inline-flex items-center gap-1">
                <ArrowUpRight className="h-3.5 w-3.5 text-green-600" /> Sale
              </span>
              <span className="inline-flex items-center gap-1">
                <ArrowDownLeft className="h-3.5 w-3.5 text-orange-600" /> Purchase
              </span>
            </div>
          }
        />
        <RecentTransactions transactions={data.recentTransactions} currency={currency} />
      </Card>

      <SaleForm open={saleOpen} onClose={() => setSaleOpen(false)} />
      <PurchaseForm open={purchaseOpen} onClose={() => setPurchaseOpen(false)} />
      <PaymentForm
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        initialDirection="RECEIVE"
      />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 7 }).map((_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 xl:gap-6">
        <Skeleton className="h-64 w-full rounded-xl xl:col-span-2" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}
