import type { Product } from '@/lib/firebase/converters';
import {siteConfig} from '../site-config';
import { fetchLimit } from '../site-config';
import { mockProducts } from './mock-store';
import { setProductChangeCursor } from '../cache/productChangeCursor';

/**
 * Fetch products for a specific branch.
 * IMPORTANT: Goes straight to the API route to avoid composite index issues
 * with client SDK (branchId + createdAt requires a Firestore composite index).
 * The Admin SDK on the server handles complex queries reliably.
 */
export async function fetchProducts(
  branchId: string,
  limitCount = 20,
  lastId?: string,
): Promise<Product[]> {
  limitCount = fetchLimit('products', limitCount);
  if (siteConfig.useMock) {
    console.log('[Mock] Using mock products (quota optimization)');
    const all = mockProducts(branchId) as Product[];
    if (lastId) {
      const idx = all.findIndex((p) => p.id === lastId);
      return all.slice(idx + 1, idx + 1 + limitCount);
    }
    return all.slice(0, limitCount);
  }

  // Direct API Route — Admin SDK handles branchId + createdAt composite queries reliably
  try {
    let url = `/api/products?branchId=${encodeURIComponent(branchId)}&limit=${limitCount}`;
    if (lastId) url += `&lastId=${lastId}`;

    const res = await fetch(url, { method: 'GET' });
    if (res.ok) {
      const cursor = Number(res.headers.get('X-Product-Change-Cursor'));
      if (Number.isFinite(cursor)) setProductChangeCursor(cursor, branchId);
      const list = await res.json();
      if (Array.isArray(list)) {
        console.log('[API] Fetched branch products', {
          branchId,
          count: list.length,
        });
        return list;
      }
    } else {
      console.error('[API Error] Products endpoint returned', res.status);
    }
  } catch (err) {
    console.error('[API Error] Branch products fetch failed:', err);
  }

  return [];
}

/**
 * Fetch all products across all branches (paginated).
 * Used by admin inventory page.
 * Falls back to server-side API route if client SDK query fails.
 */
export async function fetchAllProducts(
  limitCount = 40,
  lastId?: string,
): Promise<Product[]> {
  limitCount = fetchLimit('products', limitCount);
  if (siteConfig.useMock) {
    console.log('[Mock] Using mock products (quota optimization)');
    const all = mockProducts() as Product[];
    if (lastId) {
      const idx = all.findIndex((p) => p.id === lastId);
      return all.slice(idx + 1, idx + 1 + limitCount);
    }
    return all.slice(0, limitCount);
  }

  // Use the authenticated, branch-scoped API for every live fetch.
  try {
    let url = `/api/products?limit=${limitCount}`;
    if (lastId) url += `&lastId=${lastId}`;

    const res = await fetch(url, { method: 'GET' });
    if (res.ok) {
      const cursor = Number(res.headers.get('X-Product-Change-Cursor'));
      if (Number.isFinite(cursor)) setProductChangeCursor(cursor);
      const list = await res.json();
      if (Array.isArray(list)) return list;
    }
  } catch (err) {
    console.error('[API Error] fetchAllProducts API fallback failed:', err);
  }

  return [];
}

/**
 * Fetch ALL products for admin home (no pagination).
 * Used ONLY for admin dashboard statistics and calculations.
 * Results are cached by the caller (admin home) for 10 minutes.
 * Bypasses paginated fetchAllProducts to get the complete dataset.
 */
export async function fetchAdminAllProducts(): Promise<Product[]> {
  if (siteConfig.useMock) {
    return mockProducts() as Product[];
  }

  try {
    const res = await fetch(`/api/products?limit=${fetchLimit('products',200)}`, { cache: 'no-store' });
    if (res.ok) {
      const cursor = Number(res.headers.get('X-Product-Change-Cursor'));
      if (Number.isFinite(cursor)) setProductChangeCursor(cursor);
      const list = await res.json();
      if (Array.isArray(list)) {
        console.log('[Admin Cache] Fetched all products for dashboard', {
          count: list.length,
        });
        return list;
      }
    }
  } catch (err) {
    console.error('[Admin Cache Error] Failed to fetch all products:', err);
  }

  return [];
}
