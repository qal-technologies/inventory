'use client';
import { useState, useMemo, useEffect } from 'react';
import { useSessionStore } from '@/store/sessionStore';
import { useProducts } from '@/lib/hooks/useProducts';
import ProductCard from '@/components/shared/ProductCard';
import type { Product } from '@/lib/firebase/converters';
import SkeletonCard from '@/components/shared/SkeletonCard';
import { motion } from 'framer-motion';
import { Search, AlertCircle, MapPin } from 'lucide-react';
import Link from 'next/link';
import { useProductSearch } from '@/lib/hooks/useProductSearch';
import canAccessPage from '@/lib/auth/access';

export default function StaffHomePage() {
  const { branchId, branchName, user } = useSessionStore();
  const [fullCollection, setFullCollection] = useState<Product[]>([]);

  // Search state with debouncing
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const { data: searchedProducts, isFetching: isSearching } = useProductSearch(
    branchId || undefined,
    debouncedSearch,
    !!debouncedSearch.trim(),
  );

  // Fetch all products for the branch with 10-minute update via staleTime/gcTime
  const {
    data: productsData,
    isLoading,
    isFetching,
  } = useProducts(branchId || undefined, 30, undefined, false);

  useEffect(() => {
    if (productsData) {
      setFullCollection(productsData);
    }
  }, [productsData]);

  // Reset when branch changes
  useEffect(() => {
    setSearch('');
    setDebouncedSearch('');
  }, [branchId]);

  useEffect(() => {
    if (!search.trim() && debouncedSearch) setDebouncedSearch('');
  }, [search, debouncedSearch]);

  // Filter for display (local search over fullCollection)
  const filtered = useMemo(() => {
    const source =
      debouncedSearch.trim() ? searchedProducts || [] : fullCollection;
    const stocked = source.filter(
      (p) => p.stock > 0 && p.branchId === branchId,
    );

    if (!debouncedSearch.trim()) {
      return stocked.slice(0, 30); // Show top 30
    }

    const q = debouncedSearch.toLowerCase();
    return stocked.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p?.category?.toLowerCase().includes(q) ||
        p?.description?.toLowerCase().includes(q),
    );
  }, [fullCollection, searchedProducts, debouncedSearch, branchId]);

  const handleSearch = () => {
    setDebouncedSearch(search);
  };

  const showSkeleton = (isLoading || isSearching) && filtered.length === 0;

  if (!canAccessPage(user, '/staff/home')) return null;

  return (
    <motion.div
      className='relative height-[90vh] pb-30 px-3'
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}>
      {/* Search Bar */}
      <div className='sm:place-self-center flex sticky top-2 gap-1 items-center justify-center w-full z-90 mb-6'>
        <div className='search-wrap min-w-0'>
          <Search
            size={18}
            color='var(--text-light)'
          />
          <input
            placeholder='Search products...'
            type='search'
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            aria-label='Search products'
          />
        </div>
        {search.trim() && (
          <motion.button
            onClick={handleSearch}
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.5 }}
            className='btn btn-primary w-13 h-10 p-1'>
            <Search
              size={18}
              color='white'
            />
          </motion.button>
        )}
      </div>

      {/* Loading Skeleton */}
      {showSkeleton ?
        <div className='products-grid'>
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard
              key={i}
              index={i}
            />
          ))}
        </div>
      : !branchId && !branchName ?
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            textAlign: 'center',
            padding: '60px 20px',
            color: 'var(--text-muted)',
            fontSize: '0.95rem',
            userSelect: 'none',
            width: '100%',
            height: '50%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
          }}>
          <div
            style={{
              width: 80,
              height: 80,
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 193, 7, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <MapPin
              size={40}
              color='var(--warning)'
            />
          </div>
          <div>
            <h3 style={{ color: 'var(--text-primary)', marginBottom: 8 }}>
              No Branch Selected
            </h3>
            <p>Please select a branch to view products and start selling.</p>
          </div>
          <Link href='/staff/select-branch'>
            <button
              className='btn btn-primary h-10 px-8 border-none rounded-xl'>
              Select Branch
            </button>
          </Link>
        </motion.div>
      : filtered.length === 0 ?
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            textAlign: 'center',
            padding: '60px 20px',
            color: 'var(--text-muted)',
            fontSize: '0.95rem',
            userSelect: 'none',
            width: '100%',
            height: '50%',
            display: 'grid',
            placeContent: 'center',
          }}>
          <motion.p
            initial={{ opacity: 0, scale: 0.5, y: 5 }}
            exit={{ opacity: 0, scale: 0.5, y: 5 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            style={{ fontSize: '6rem', marginBottom: 2 }}>
            🛍️
          </motion.p>
          <p>
            {debouncedSearch ?
              `No products match "${debouncedSearch}"`
            : 'No products found at this branch'}
          </p>
          {debouncedSearch && fullCollection.length > 0 && (
            <p
              style={{
                fontSize: '0.85rem',
                marginTop: 8,
                color: 'var(--text-light)',
              }}>
              Try searching for different keywords
            </p>
          )}
        </motion.div>
      : <div className='products-grid'>
          {filtered.map((product, i) => (
            <ProductCard
              viewOnly={user?.access === 'staff-view'}
              key={product.id + i}
              product={product}
              index={i}
            />
          ))}
        </div>
      }

      {/* No real-time data error state */}
      {!isLoading && !isFetching && fullCollection.length === 0 && !search && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          style={{
            marginTop: 24,
            position: 'absolute',
            bottom: '15%',
            padding: '12px',
            borderRadius: '18px',
            backgroundColor: 'rgba(255, 193, 7, 0.05)',
            border: '1px solid rgba(255, 193, 7, 0.1)',
            color: 'var(--text-light)',
            fontSize: '0.9rem',
            display: 'flex',
            gap: '12px',
            alignItems: 'flex-start',
            width: '95%',
            maxWidth: '500px',
            placeSelf: 'center',
          }}>
          <AlertCircle
            size={20}
            style={{ marginTop: '2px', flexShrink: 0 }}
          />
          <div>
            <strong>No products found</strong>
            <p
              style={{
                marginTop: '4px',
                opacity: 0.9,
                fontSize: '0.85rem',
                lineHeight: '1.2rem',
              }}>
              This branch has no products in inventory yet or they might be out
              of stock. Contact your administrator to add products or update
              stock.
            </p>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}
