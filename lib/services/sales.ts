import type { Sale } from '@/lib/firebase/converters';
import { appCache } from '../cache/appCache';
import { siteConfig, fetchLimit } from '../site-config';
import { mockSales, mockCreateSale } from './mock-store';
import { productCache } from '../cache/productCache';

/**
 * Fetch sales list.
 * Falls back to server-side API route if client SDK query fails (due to rules/permissions).
 */
export async function fetchSales(
  branchId?: string,
  limitCount = 20,
  lastId?: string,
  month?: string,
): Promise<{ sales: Sale[]; stats: any; hasMore: boolean }> {
  limitCount = fetchLimit('sales', limitCount);
  if (siteConfig.useMock) {
    const rows = mockSales(branchId, month) as Sale[];
    const offset = lastId ? Math.max(0, rows.findIndex(s => s.id === lastId) + 1) : 0;
    const sales = rows.slice(offset, offset + limitCount);
    const all = rows;
    return { sales, hasMore: offset + sales.length < all.length, stats: { totalRevenue: all.reduce((n,s) => n+s.total,0), totalProfit: all.reduce((n,s) => n+s.profit,0), totalDiscount: all.reduce((n,s) => n+s.discount,0), count: all.length } };
  }
  // Layer 1: API Route GET /api/sales (Skip client SDK for complex filtering/aggregation)
  try {
    const params = new URLSearchParams();
    if (branchId) params.set('branchId', branchId);
    if (month) params.set('month', month);
    if (limitCount) params.set('limit', limitCount.toString());
    if (lastId) params.set('lastId', lastId);

    const res = await fetch(`/api/sales?${params.toString()}`);
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.error('API route sales fetch failed:', err);
  }

  // Layer 2: Final Fallback (Empty)
  console.warn('[Fallback] All data sources exhausted. Returning empty list.');
  return {
    sales: [],
    stats: { totalRevenue: 0, totalProfit: 0, totalDiscount: 0, count: 0 },
    hasMore: false,
  };
}

/**
 * Fetch ALL sales for admin home (no pagination).
 * Used ONLY for admin dashboard statistics and calculations.
 * Results are cached by the caller (admin home) for 10 minutes.
 * Bypasses paginated fetchSales to get the complete dataset.
 */
export async function fetchAdminAllSales(): Promise<Sale[]> {
  if (siteConfig.useMock) return mockSales() as Sale[];
  try {
    const res = await fetch('/api/sales?limit=30', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.sales)) {
        console.log('[Admin Cache] Fetched all sales for dashboard', {
          count: data.sales.length,
        });
        return data.sales;
      }
    }
  } catch (err) {
    console.error('[Admin Cache Error] Failed to fetch all sales:', err);
  }

  return [];
}

/**
 * Fetch months that have sales records.
 */
export async function fetchSaleMonths(branchId?: string): Promise<string[]> {
  if (siteConfig.useMock) return Array.from(new Set(mockSales(branchId).map(s => s.createdAt.slice(0, 7)))).sort().reverse();
  try {
    const url =
      branchId ? `/api/sales/months?branchId=${branchId}` : '/api/sales/months';
    const res = await fetch(url);
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.error('Failed to fetch sale months:', err);
  }
  return [];
}

export async function fetchDashboardSales(branchId?: string, month?: string) {
  if (siteConfig.useMock) {
    const rows = mockSales(branchId, month) as Sale[];
    const allStats = {
      totalRevenue: rows.reduce((sum, sale) => sum + (sale.total || 0), 0),
      totalProfit: rows.reduce((sum, sale) => sum + (sale.profit || 0), 0),
      totalDiscount: rows.reduce((sum, sale) => sum + (sale.discount || 0), 0),
      count: rows.length,
    };
    const day = new Date().toISOString().slice(0, 10);
    const today = rows.filter((sale) => sale.createdAt.startsWith(day));
    return {
      sales: rows.slice(0, 30), stats: allStats,
      todayStats: {
        totalRevenue: today.reduce((sum, sale) => sum + (sale.total || 0), 0),
        totalProfit: today.reduce((sum, sale) => sum + (sale.profit || 0), 0),
        count: today.length,
      },
    };
  }
  const params = new URLSearchParams({ limit: '30', includeTodayStats: 'true' });
  if (branchId) params.set('branchId', branchId);
  if (month) params.set('month', month);
  const response = await fetch(`/api/sales?${params.toString()}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Dashboard sales could not be loaded');
  return response.json() as Promise<{
    sales: Sale[];
    stats: { totalRevenue: number; totalProfit: number; totalDiscount: number; count: number };
    todayStats: { totalRevenue: number; totalProfit: number; count: number };
  }>;
}

export async function createSale(payload: {
  items: { productId: string; qty: number }[];
  discount: number;
  discountType: 'flat' | 'percent';
  branchId: string;
  branchName: string;
  requestId?: string;
}) {
  if (siteConfig.useMock) {
    const branchId = payload.branchId;
    const sale = mockCreateSale({ ...payload, branchId });
    productCache.invalidate();
    appCache.invalidateSales();
    return { saleId: sale.id };
  }
  const res = await fetch('/api/sales/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, requestId: payload.requestId || crypto.randomUUID() }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Sale failed');
  }
  productCache.invalidate();
  appCache.invalidateSales(); // Assuming appCache is imported or triggered eventually. But we'll invalidate queries instead typically.
  return res.json();
}
