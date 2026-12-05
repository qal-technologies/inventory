'use client';
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchSaleMonths, fetchDashboardSales } from '@/lib/services/sales';
import { motion } from 'framer-motion';
import {
  TrendingUp,
  DollarSign,
  ShoppingBag,
  Package,
  Award,
  RefreshCw,
  BadgeDollarSign,
  ShoppingBasket,
} from 'lucide-react';
import { siteConfig } from '@/lib/site-config';
import { useBranches } from '@/lib/hooks/useBranches';
import { useSessionStore } from '@/store/sessionStore';
import { formatMonthLabel } from '@/lib/utils/dateUtils';
import { toast } from 'react-hot-toast';
import canAccessPage from '@/lib/auth/access';

export default function AdminHomePage() {
  const currency = siteConfig.branding.currencySymbol || '₦';
  const queryClient = useQueryClient();

  const { branchId, month, setBranch, setMonth, user } = useSessionStore();

  const { data: branches } = useBranches();

  // The API returns the initialized aggregate plus a bounded recent-sale page.
  const {
    data: salesData,
    isLoading: salesLoading,
    isFetching: salesFetching,
  } = useQuery({
    queryKey: ['dashboard-sales', branchId, month],
    queryFn: () =>
      fetchDashboardSales(branchId || undefined, month || undefined),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: availableMonths } = useQuery({
    queryKey: ['sale-months', branchId],
    queryFn: () => fetchSaleMonths(branchId || undefined),
  });

  const monthOptions = useMemo(() => {
    return (availableMonths || []).map((ym) => ({
      value: ym,
      label: formatMonthLabel(ym),
    }));
  }, [availableMonths]);

  // Handle Refresh
  const handleRefresh = async () => {
    const toastId = toast.loading('Refreshing dashboard data...');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dashboard-sales'] }),
    ]);
    toast.success('Data is up to date', { id: toastId });
  };

  // ── Filtering ─────────────────────────────────────────────────────────────────
  const filteredSales = useMemo(() => {
    if (!salesData?.sales) return [];
    let _sales = salesData.sales;
    if (branchId) {
      _sales = _sales.filter((s) => s.branchId === branchId);
    }
    if (month) {
      _sales = _sales.filter((s) => s.createdAt.startsWith(month));
    }
    return _sales;
  }, [salesData, branchId, month]);

  // ── Compute stats ─────────────────────────────────────────────────────────────
  const todayRevenue = Number(salesData?.todayStats?.totalRevenue || 0);
  const todayProfit = Number(salesData?.todayStats?.totalProfit || 0);

  const {
    totalRevenue = 0,
    totalProfit = 0,
    totalDiscount = 0,
    count: totalSalesCount = 0,
  } = salesData?.stats || {};

  const avgProfitMargin =
    totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(1) : '0';

  // Best selling products
  const bestSellers = useMemo(() => {
    const ranks: Record<
      string,
      { name: string; qty: number; revenue: number }
    > = {};
    filteredSales.forEach((sale) => {
      sale.items.forEach((item) => {
        const id = item.productId || item.name;
        if (!ranks[id]) {
          ranks[id] = { name: item.name, qty: 0, revenue: 0 };
        }
        ranks[id].qty += item.qty || 0;
        ranks[id].revenue += (item.sellingPrice || 0) * (item.qty || 0);
      });
    });
    return Object.values(ranks)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);
  }, [filteredSales]);

  const stats = [
    {
      label: "Today's Revenue",
      value: `${currency}${todayRevenue.toLocaleString()}`,
      icon: BadgeDollarSign,
      color: 'var(--accent-deep)',
    },
    {
      label: "Today's Profit",
      value: `${currency}${todayProfit.toLocaleString()}`,
      icon: TrendingUp,
      color: 'var(--success)',
    },
    {
      label: 'Total Sales',
      value: totalSalesCount.toString(),
      icon: ShoppingBag,
      color: 'var(--info)',
    },
    {
      label: 'Total Profit',
      value: `${currency}${totalProfit.toLocaleString()}`,
      icon: DollarSign,
      color: '#8B5CF6',
    },
  ];

  const recentSales = filteredSales.slice(0, 5);
  const isLoading = salesLoading;
  const isFetching = salesFetching;

  if (!canAccessPage(user, '/admin/home')) return null;

  return (
    <div>
      <div className='flex items-center justify-between mb-4 flex-wrap gap-2'>
        <div>
          <h1 className='mb-1'>Dashboard</h1>
          <p className='text-xs text-muted'>
            Overview of your business performance
          </p>
        </div>

        <div className='flex items-center overflow-x-auto gap-2'>
          <button
            onClick={handleRefresh}
            disabled={isFetching}
            className='btn-outline'
            style={{
              height: 37,
              padding: '10px',
              cursor: 'pointer',
              display: 'flex',
              border: '1px solid var(--accent)',
              borderRadius: '18px',
              gap: 6,
              alignItems: 'center',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--accent-deep)',
            }}>
            <RefreshCw
              size={16}
              className={isFetching ? 'spin' : ''}
            />
          </button>

          {/* Branch filter */}
          <select
            className='input-base'
            style={{
              width: 'auto',
              minWidth: 150,
              height: 40,
              padding: '0 10px',
            }}
            value={branchId || ''}
            onChange={(e) => {
              const bId = e.target.value;
              const bName = branches?.find((b) => b.id === bId)?.name || null;
              setBranch(bId || null, bName);
            }}>
            <option value=''>All Branches</option>
            {branches?.map((b) => (
              <option
                key={b.id}
                value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          {/* Month filter */}
          <select
            className='input-base'
            style={{
              width: 'auto',
              minWidth: 160,
              height: 40,
              padding: '0 10px',
            }}
            value={month || ''}
            onChange={(e) => setMonth(e.target.value || null)}>
            <option value=''>All Months</option>
            {monthOptions.map((m) => (
              <option
                key={m.value}
                value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Stats Cards */}
      <div
        className='stats-grid'
        style={{
          marginBottom: 24,
          overflowX: 'auto',
          scrollBehavior: 'smooth',
        }}>
        {stats.map((s, i) => {
          const Icon = s.icon;
          return (
            <motion.div
              key={s.label}
              className='stat-card'
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08 }}>
              <div style={{ gap: 10, alignItems: 'center', display: 'flex' }}>
                <Icon
                  size={20}
                  color={s.color}
                />
                <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  {s.label}
                </p>
              </div>
              <p
                className='break-all'
                style={{
                  fontSize: '1.75rem',
                  fontWeight: 800,
                  marginTop: 6,
                  color: 'var(--text-primary)',
                }}>
                {isLoading ?
                  <span
                    className='skeleton'
                    style={{ width: 80, height: 25, display: 'inline-block' }}
                  />
                : s.value}
              </p>
            </motion.div>
          );
        })}
      </div>

      <div className='grid gap-2 mb-5 grid_template_columns-1fr'>
        {/* Row 1: Best Sellers */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr',
            gap: 15,
            borderRadius: '25px',
          }}
          className='form-grid-2'>
          {!isLoading && bestSellers.length > 0 && (
            <div
              className='glass'
              style={{ padding: 20 }}>
              <h3
                style={{
                  marginBottom: 16,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                <Award
                  size={25}
                  color='var(--warning)'
                />{' '}
                Best Selling Products
              </h3>
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {bestSellers.map((item, index) => (
                  <div
                    key={item.name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}>
                      <span
                        style={{
                          fontWeight: 800,
                          color: 'var(--accent-deep)',
                          width: 20,
                        }}>
                        {index + 1}.
                      </span>
                      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                        {item.name}
                      </span>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 15,
                        fontSize: '0.85rem',
                      }}>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {item.qty} sold
                      </span>
                      <span style={{ fontWeight: 700 }}>
                        {currency}
                        {item.revenue.toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Row 2: Recent Sales & Business Summary */}
        <div className='grid sm:grid-cols-2 gap-2'>
          {/* Recent Sales */}
          {!isLoading && recentSales.length > 0 && (
            <div
              className='glass'
              style={{ padding: 15, borderRadius: '25px' }}>
              <h3
                style={{
                  marginBottom: 10,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}>
                <ShoppingBasket
                  size={25}
                  color='var(--accent-deep)'
                />{' '}
                Recent Sales
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {recentSales.map((sale, i) => (
                  <motion.div
                    key={sale.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.04 }}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 0',
                      borderBottom:
                        i < recentSales.length - 1 ?
                          '1px solid var(--border)'
                        : 'none',
                    }}>
                    <div>
                      <p style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                        {sale.items.map((it) => it.name).join(', ')}
                      </p>
                      <p
                        style={{
                          fontSize: '0.7rem',
                          color: 'var(--text-muted)',
                        }}>
                        {sale.branchName} ·{' '}
                        {sale.items.reduce((sum, it) => sum + it.qty, 0)}{' '}
                        item(s)
                      </p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <p
                        style={{
                          fontWeight: 700,
                          color: 'var(--accent-deep)',
                        }}>
                        {currency}
                        {(sale.total || 0).toLocaleString()}
                      </p>
                      <p
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--success)',
                        }}>
                        +{currency}
                        {(sale.profit || 0).toLocaleString()}
                      </p>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          )}

          {/* Business Summary */}
          <div className='glass h-fit rounded-xl p-4'>
            <h3
              style={{
                marginBottom: 16,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}>
              <Package
                size={25}
                color='var(--accent-deep)'
              />{' '}
              Business Summary
            </h3>
            <div className='summary-row'>
              <span style={{ color: 'var(--text-muted)' }}>Total Revenue</span>
              <span style={{ fontWeight: 700 }}>
                {currency}
                {totalRevenue.toLocaleString()}
              </span>
            </div>
            <div className='summary-row'>
              <span style={{ color: 'var(--text-muted)' }}>Total Profit</span>
              <span style={{ fontWeight: 700, color: 'var(--success)' }}>
                {currency}
                {totalProfit.toLocaleString()}
              </span>
            </div>
            <div className='summary-row'>
              <span style={{ color: 'var(--text-muted)' }}>
                Total Discount Given
              </span>
              <span style={{ fontWeight: 700, color: 'var(--danger)' }}>
                {currency}
                {totalDiscount.toLocaleString()}
              </span>
            </div>
            <div className='summary-row'>
              <span style={{ color: 'var(--text-muted)' }}>
                Avg Profit Margin
              </span>
              <span style={{ fontWeight: 700 }}>{avgProfitMargin}%</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
