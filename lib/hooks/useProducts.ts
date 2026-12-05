'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { fetchProducts, fetchAllProducts } from '@/lib/services/products';
import { productCache } from '@/lib/cache/productCache';
import { siteConfig } from '@/lib/site-config';
import { getProductChangeCursor, setProductChangeCursor } from '@/lib/cache/productChangeCursor';
import type { Product } from '@/lib/firebase/converters';

/**
 * Hook for fetching paginated products with client-side caching
 * Implements exponential backoff and proper cache validation
 *
 * @param branchId - Optional branch filter
 * @param limitCount - Items per page
 * @param lastId - Cursor for pagination
 */
export function useProducts(
  branchId?: string,
  limitCount: number = 20,
  lastId?: string,
  useFullCache: boolean = false
) {
  const queryClient = useQueryClient();
  const cacheKey = branchId ? `products:${branchId}` : 'products:all';

  useEffect(() => {
    if (siteConfig.useMock || (siteConfig.Db2Use || 1) < 2 || !branchId) return;
    let disposed = false;
    let cursor = getProductChangeCursor(branchId);
    const poll = async () => {
      if (disposed || document.visibilityState !== 'visible' || cursor === null) return;
      try {
        const params = new URLSearchParams({ after:String(cursor) });
        params.set('branchId',branchId);
        const response = await fetch(`/api/products/changes?${params}`,{cache:'no-store'});
        if (!response.ok) return;
        const result = await response.json() as {changes:Array<{id:number;productId:string;branchId:string;operation:string;product:Product|null}>;cursor:number};
        for (const change of result.changes) {
          cursor = Math.max(cursor,change.id); setProductChangeCursor(cursor,branchId);
          const key = `products:${branchId}`;
          if (change.operation === 'delete') productCache.removeItem(key,change.productId);
          else if (change.product) productCache.upsertItem(key,change.product);
          const cachedQueries = queryClient.getQueriesData<Product[]>({queryKey:['products',branchId]});
          for (const [queryKey,data] of cachedQueries) {
            if (!Array.isArray(data)) continue;
            const queryBranch = queryKey[1] as string|undefined;
            if (queryBranch !== branchId) continue;
            const next = change.operation === 'delete'
              ? data.filter(product=>product.id!==change.productId)
              : change.product ? [change.product,...data.filter(product=>product.id!==change.productId)] : data;
            queryClient.setQueryData(queryKey,next);
          }
          const searchQueries = queryClient.getQueriesData<Product[]>({queryKey:['product-search']});
          for (const [queryKey,data] of searchQueries) {
            if (!Array.isArray(data)) continue;
            const queryBranch = queryKey[1] as string|undefined;
            const queryText = String(queryKey[2] || '').trim().toLowerCase();
            if (queryBranch && queryBranch !== branchId) continue;
            const next = data.filter(product=>product.id!==change.productId);
            if (change.operation !== 'delete' && change.product && `${change.product.name} ${change.product.category || ''}`.toLowerCase().includes(queryText)) next.push(change.product);
            queryClient.setQueryData(queryKey,next.slice(0,30));
          }
        }
        cursor = Math.max(cursor,result.cursor || cursor); setProductChangeCursor(cursor,branchId);
      } catch { /* Keep the last good product cache during brief network interruptions. */ }
    };
    const initialTimer=setTimeout(()=>void poll(),2000);
    const interval=setInterval(()=>void poll(),Math.max(60_000,siteConfig.liveRefresh?.productChangesIntervalMs || 5 * 60_000));
    return ()=>{disposed=true;clearTimeout(initialTimer);clearInterval(interval);};
  },[branchId,queryClient]);

  return useQuery({
    queryKey: ['products', branchId, limitCount, lastId, useFullCache],
    queryFn: async () => {
      if (useFullCache) {
        const cached = productCache.get(cacheKey);
        if (cached) return cached;

        // If not in cache and requesting full collection, fetch a large amount
        const data = branchId
          ? await fetchProducts(branchId, 5000)
          : await fetchAllProducts(5000);

        if (data.length > 0) {
          productCache.set(cacheKey, data);
        }
        return data;
      }

      // Check client cache first (only for initial fetch, not pagination)
      if (!lastId) {
        const cached = productCache.get(cacheKey);
        if (cached) {
          console.log('[Product Cache Hit]', { branchId, cacheKey });
          return cached;
        }
      }

      // Fetch from service
      const data = branchId
        ? await fetchProducts(branchId, limitCount, lastId)
        : await fetchAllProducts(limitCount, lastId);

      // Update cache only for first page
      if (!lastId && data.length > 0) {
        productCache.set(cacheKey, data);
      }

      return data;
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // Keep in memory for 10 minutes
    retry: (failureCount, error: any) => {
      // Don't retry on auth errors
      if (error?.status === 403) return false;
      return failureCount < 2;
    },
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
  });
}
