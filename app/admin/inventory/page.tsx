'use client';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { uploadProductImage } from '@/lib/cloudinary';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  ImageIcon,
  RefreshCw,
  ShoppingBasket,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { toastError } from '@/lib/error-handler';
import { useBranches } from '@/lib/hooks/useBranches';
import { useProducts } from '@/lib/hooks/useProducts';
import { useSessionStore } from '@/store/sessionStore';
import type { Product } from '@/lib/firebase/converters';
import { productCache } from '@/lib/cache/productCache';
import { fetchLimit, siteConfig } from '@/lib/site-config';
import { mockAddProducts, mockDeleteProduct } from '@/lib/services/mock-store';
import { useProductSearch } from '@/lib/hooks/useProductSearch';
import { fetchAllProducts, fetchProducts } from '@/lib/services/products';
import canAccessPage from '@/lib/auth/access';
import { groupProducts } from '@/lib/products/grouping';
import { productForBranch } from '@/lib/products/branch-stock';
import { useRouter } from 'next/navigation';

type Tab = 'products' | 'add';

export default function AdminInventoryPage() {
  const [tab, setTab] = useState<Tab>('products');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const queryClient = useQueryClient();
  const router = useRouter();

  const handleSearch = () => {
    setDebouncedSearch(search);
  };

  useEffect(() => {
    if (!search.trim()) setDebouncedSearch('');
  }, [search]);

  const { branchId, setBranch, user } = useSessionStore();
  const { data: searchedProducts } = useProductSearch(
    branchId || undefined,
    debouncedSearch,
    !!debouncedSearch.trim(),
  );
  const currency = siteConfig.branding.currencySymbol || '₦';

  const { data: branches } = useBranches();

  const getBranchName = useCallback(
    (id?: string) => {
      if (!id) return 'General';
      const b = branches?.find((b) => b.id === id);
      return b?.name || id;
    },
    [branches],
  );

  const [fullCollection, setFullCollection] = useState<Product[]>([]);
  const [visibleCount, setVisibleCount] = useState(30);
  const [hasMorePages, setHasMorePages] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const pageSize = fetchLimit('products');

  // Reset pagination when filter or search changes
  useEffect(() => {
    setVisibleCount(30);
  }, [debouncedSearch, branchId]);

  const {
    data: productsData,
    isLoading,
    isFetching,
    refetch,
  } = useProducts(branchId || undefined, pageSize);

  useEffect(() => {
    if (productsData) {
      setFullCollection(productsData);
      setHasMorePages(productsData.length === pageSize);
    }
  }, [productsData, pageSize]);

  const loadMoreProducts = async () => {
    if (loadingMore || !hasMorePages || debouncedSearch.trim()) return;
    setLoadingMore(true);
    try {
      const lastId = fullCollection.at(-1)?.id;
      const nextPage =
        branchId ?
          await fetchProducts(branchId, pageSize, lastId)
        : await fetchAllProducts(pageSize, lastId);
      const seen = new Set(fullCollection.map((product) => product.id));
      const unique = nextPage.filter((product) => !seen.has(product.id));
      setFullCollection((current) => [...current, ...unique]);
      setHasMorePages(nextPage.length === pageSize && unique.length > 0);
      setVisibleCount((count) => count + 30);
    } catch (error) {
      toastError(error, 'Could not load more products');
    } finally {
      setLoadingMore(false);
    }
  };

  const fullFiltered = useMemo(() => {
    let list =
      debouncedSearch.trim() && searchedProducts ?
        searchedProducts
      : fullCollection;

    // Robust branch filter
    if (branchId) {
      list = list.flatMap((product) => {
        const scoped = productForBranch(product, branchId);
        return scoped ? [scoped] : [];
      });
    }

    // Sort by branch if "All Branches" is selected to "categorize"
    if (!branchId) {
      list = [...list].sort((a, b) =>
        (getBranchName(a.branchId) || '').localeCompare(
          getBranchName(b.branchId) || '',
        ),
      );
    }

    if (debouncedSearch.trim() && !searchedProducts) {
      const q = debouncedSearch.toLowerCase();
      list = list.filter(
        (p: Product) =>
          p.name.toLowerCase().includes(q) ||
          p?.category?.toLowerCase().includes(q) ||
          getBranchName(p.branchId).toLowerCase().includes(q),
      );
    }
    return groupProducts(list);
  }, [
    fullCollection,
    searchedProducts,
    debouncedSearch,
    branchId,
    branches,
    getBranchName,
  ]);

  const filtered = useMemo(() => {
    return fullFiltered.slice(0, visibleCount);
  }, [fullFiltered, visibleCount]);

  // Delete product
  const deleteMut = useMutation({
    mutationFn: async ({ id, branchId }: { id: string; branchId: string }) => {
      if (siteConfig.useMock) {
        mockDeleteProduct(id, branchId);
        productCache.invalidate();
        return;
      }
      const res = await fetch(
        `/api/products/${id}?branchId=${encodeURIComponent(branchId)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const result = await res.json().catch(() => ({}));
        throw new Error(result.error || 'Delete failed');
      }
    },
    onSuccess: () => {
      // Invalidate all product-related query keys
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      productCache.invalidate();
      toast.success('Product deleted');
    },
    onError: (err) => toastError(err, 'Delete failed'),
  });

  const editProduct = (id: string) => {
    router.push(`/admin/inventory/${id}/edit`);
  };

  if (!canAccessPage(user, '/admin/inventory')) return null;

  return (
    <div>
      <div className='mb-3 flex flex-wrap items-center justify-between gap-1 sm:grid sm:justify-center'>
        <h1 className='sm:place-self-center'>Inventory</h1>
        <div className='tabs'>
          <button
            className={`tab-btn ${tab === 'products' ? 'active' : ''}`}
            onClick={() => setTab('products')}>
            Products
          </button>
          <button
            className={`tab-btn ${tab === 'add' ? 'active' : ''}`}
            onClick={() => setTab('add')}>
            <Plus
              size={14}
              className='inline align-middle'
            />{' '}
            Add
          </button>
        </div>
      </div>

      <AnimatePresence mode='sync'>
        {tab === 'products' ?
          <motion.div
            key='products-wrapper'
            initial={{ opacity: 0, y: 10, scale: 0.5 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.5, y: 10 }}
            className='relative'>
            {/* Search and filter toolbar */}
            <div className='mb-8 flex flex-wrap items-center gap-2 sm:place-self-center'>
              <div className='flex flex-1 gap-1 items-center justify-center min-w-[260px]'>
                <motion.div className='search-wrap flex-1 h-[45px] min-w-0'>
                  <Search
                    size={18}
                    color='var(--text-light)'
                  />
                  <input
                    placeholder='Search inventory...'
                    value={search}
                    type='search'
                    onChange={(e) => {
                      setSearch(e.target.value);
                    }}
                    aria-label='Search inventory'
                  />
                </motion.div>
                {search.trim() && (
                  <motion.button
                    onClick={handleSearch}
                    initial={{ opacity: 0, scale: 0.5 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.5 }}
                    className='btn btn-primary h-10 w-11 p-0'>
                    <Search
                      size={16}
                      color='white'
                    />
                  </motion.button>
                )}
              </div>

              <div className='flex items-center gap-2'>
                <button
                  className='btn btn-ghost w-15 h-10'
                  onClick={() => {
                    productCache.invalidate();
                    refetch();
                  }}
                  disabled={isFetching}
                  title='Refresh cache'>
                  <RefreshCw
                    size={18}
                    color='var(--pink-600)'
                    className={isFetching ? 'spin' : ''}
                  />
                </button>
                <select
                  className='input-base h-10 min-w-[170px] w-auto px-2.5 cursor-pointer'
                  value={branchId || ''}
                  onChange={(e) => {
                    const bId = e.target.value;
                    const bName =
                      branches?.find((b) => b.id === bId)?.name || null;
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
              </div>
            </div>

            {/* Products table */}
            <div className='glass overflow-auto p-0'>
              <table className='inv-table'>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Buy</th>
                    <th>Sell</th>
                    <th>Margin</th>
                    <th>Stock</th>
                    <th>Branch</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ?
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i}>
                        {Array.from({ length: 7 }).map((_, j) => (
                          <td key={j}>
                            <div
                              className='skeleton'
                              style={{ height: 16, width: '80%' }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))
                  : filtered.length === 0 ?
                    <tr>
                      <td
                        colSpan={7}
                        style={{
                          textAlign: 'center',
                          padding: 40,
                          color: 'var(--text-muted)',
                        }}>
                        No products found
                      </td>
                    </tr>
                  : filtered.map((p, i) => {
                      const margin =
                        p.sellingPrice > 0 ?
                          (
                            ((p.sellingPrice - p.buyingPrice) /
                              p.sellingPrice) *
                            100
                          ).toFixed(1)
                        : '0';
                      return (
                        <motion.tr
                          key={p.id}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ delay: i * 0.03 }}
                          onDoubleClick={() => editProduct(p.id)}>
                          <td>
                            <div className='flex items-center gap-2.5'>
                              <div className='flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-[var(--pink-100)]'>
                                {p.imageUrl ?
                                  <img
                                    src={p.imageUrl}
                                    alt=''
                                    className='h-full w-full object-cover'
                                  />
                                : <ShoppingBasket
                                    size={18}
                                    color='var(--pink-300)'
                                  />
                                }
                              </div>
                              <div>
                                <span className='text-sm font-semibold text-[var(--text-primary)]'>
                                  {p.name}
                                </span>
                                <br />
                                <span className='text-xs text-[var(--text-muted)]'>
                                  {p.category}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            {currency}
                            {p.buyingPrice.toLocaleString()}
                          </td>
                          <td className='font-semibold'>
                            {currency}
                            {p.sellingPrice.toLocaleString()}
                          </td>
                          <td>
                            <span className='badge badge-success'>
                              {margin}%
                            </span>
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                p.stock <= p.reorder ? 'badge-danger' : ''
                              }`}>
                              {p.stock}
                            </span>
                          </td>
                          <td className='text-xs'>
                            {p.branchIds.map(getBranchName).join(', ')}
                          </td>
                          <td>
                            <div className='flex gap-2'>
                              <button
                                className='btn btn-ghost btn-sm p-1.5'
                                onClick={() => editProduct(p.id)}>
                                <Pencil size={14} />
                              </button>
                              <button
                                className='btn btn-ghost btn-sm p-1.5 text-[var(--danger)]'
                                onClick={() => {
                                  const options = p.branchStocks
                                    .map(
                                      (row, index) =>
                                        `${index + 1}. ${getBranchName(row.branchId)}`,
                                    )
                                    .join('\n');
                                  const choice = window.prompt(
                                    p.branchStocks.length > 1 ?
                                      `Remove ${p.name} from which branch?\n${options}`
                                    : `Remove ${p.name} from ${getBranchName(p.branchStocks[0]?.branchId)}?`,
                                    p.branchStocks.length === 1 ? 'Yes' : '',
                                  );
                                  const index =
                                    (
                                      p.branchStocks.length === 1 &&
                                      choice?.trim().toLowerCase() === 'yes'
                                    ) ?
                                      0
                                    : Number(choice) - 1;

                                  // if(choice?.trim() === 'All') deleteMut.mutate({});

                                  if (
                                    choice === null ||
                                    !Number.isInteger(index) ||
                                    index < 0 ||
                                    index >= p.branchStocks.length
                                  )
                                    return toast.error(
                                      `Cancelled: Please enter the index of the branch. (1, 2, 3 ...)`,
                                    );

                                  if (
                                    confirm(
                                      `Remove ${p.name} from ${getBranchName(p.branchStocks[index].branchId)}? Stock at other branches will remain.`,
                                    )
                                  )
                                    deleteMut.mutate({
                                      id: p.id,
                                      branchId: p.branchStocks[index].branchId,
                                    });
                                }}>
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </motion.tr>
                      );
                    })
                  }
                </tbody>
              </table>
            </div>

            {(fullFiltered.length > visibleCount ||
              (!debouncedSearch.trim() && hasMorePages)) && (
              <div className='my-7 mb-12 flex justify-center'>
                <button
                  disabled={loadingMore}
                  onClick={() => {
                    if (fullFiltered.length > visibleCount)
                      setVisibleCount((prev) => prev + 30);
                    else void loadMoreProducts();
                  }}
                  className='btn btn-primary flex min-w-40 items-center justify-center gap-2 rounded-full px-7 py-3 shadow-lg transition-all'>
                  {loadingMore ? 'Loading…' : 'See More'}
                </button>
              </div>
            )}
          </motion.div>
        : <AddProductForm
            key='add'
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ['admin-products'] });
              queryClient.invalidateQueries({ queryKey: ['products'] });
              setTab('products');
            }}
          />
        }
      </AnimatePresence>
    </div>
  );
}

// ─── Add Product Form ────────────────────────────────────────────────────────

function AddProductForm({ onSuccess }: { onSuccess: () => void }) {
  const [form, setForm] = useState<{
    name: string;
    description: string;
    category: string;
    reorder: string;
    buyingPrice: string;
    sellingPrice: string;
    stock: string;
    branchId: string[];
  }>({
    name: '',
    description: '',
    category: 'General',
    reorder: '',
    buyingPrice: '',
    sellingPrice: '',
    stock: '',
    branchId: [],
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [loading, setLoading] = useState(false);
  const [stockByBranch, setStockByBranch] = useState<Record<string, string>>(
    {},
  );
  const currency = siteConfig.branding.currencySymbol || '₦';

  // Fetch branches for dropdown
  const { data: branches } = useBranches();

  const handleImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && siteConfig.imageUpload) {
      setImageFile(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const disableBtn =
    loading ||
    !form.name ||
    !form.buyingPrice ||
    !form.sellingPrice ||
    !form.branchId ||
    !form.branchId.length ||
    Number(form.reorder || 0) >
      Math.min(
        ...form.branchId.map(
          (id) => Number(stockByBranch[id] ?? form.stock) || 0,
        ),
      );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disableBtn) {
      return toast.error('Fill in all required fields');
    }
    setLoading(true);
    try {
      if (siteConfig.useMock) {
        mockAddProducts(
          {
            name: form.name.trim(),
            description: form.description,
            imageUrl: '',
            sellingPrice: Number(form.sellingPrice),
            buyingPrice: Number(form.buyingPrice),
            reorder: Number(form.reorder) || 0,
            category: form.category,
          },
          form.branchId.map((id) => ({
            branchId: id,
            stock: Number(stockByBranch[id] ?? form.stock) || 0,
          })),
        );
        productCache.invalidate();
        toast.success('Product added to this demo session');
        onSuccess();
        return;
      }
      let imageUrl = '';
      if (imageFile && siteConfig.imageUpload) {
        imageUrl = await uploadProductImage(imageFile);
      }

      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          sellingPrice: Number(form.sellingPrice),
          buyingPrice: Number(form.buyingPrice),
          stock: Number(form.stock) || 0,
          branchStocks: form.branchId.map((id) => ({
            branchId: id,
            stock: Number(stockByBranch[id] ?? form.stock) || 0,
          })),
          reorder: Number(form.reorder) || 0,
          imageUrl,
        }),
      });
      if (!res.ok) throw new Error('Failed to create product');
      toast.success('Product added! 🎉');
      onSuccess();
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };

  const profit =
    (Number(form.sellingPrice) || 0) - (Number(form.buyingPrice) || 0);
  const margin =
    Number(form.sellingPrice) > 0 ?
      ((profit / Number(form.sellingPrice)) * 100).toFixed(1)
    : '0';

  return (
    <motion.form
      initial={{ opacity: 0, y: 10, scale: 0.5 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.5, y: 10 }}
      onSubmit={handleSubmit}
      className='glass sm:place-self-center mt-6 max-w-lg p-5 mb-10 rounded-xl'>
      <h3 className='mb-4'>Add New Product</h3>

      <div className='flex flex-col gap-2'>
        {/* Image upload */}
        {siteConfig.imageUpload && (
          <div className='form-group'>
            <label className='form-label text-xs px-1'>Product Image</label>
            <label className='dropzone flex flex-col items-center gap-1.5'>
              {imagePreview ?
                <img
                  src={imagePreview}
                  alt='Preview'
                  style={{
                    width: 120,
                    height: 120,
                    objectFit: 'cover',
                    borderRadius: 'var(--radius-md)',
                  }}
                />
              : <ImageIcon
                  size={32}
                  color='var(--pink-300)'
                />
              }
              <span className='text-xs text-muted'>
                {imagePreview ? 'Image uploaded' : 'Click to upload image'}
              </span>
              <input
                disabled={!siteConfig.imageUpload}
                type='file'
                accept='image/*'
                className='hidden'
                onChange={handleImage}
              />
            </label>
          </div>
        )}
        <div className='form-group'>
          <label className='form-label gap-1 px-1 text-sm'>Name *</label>
          <input
            className='input-base rounded-lg'
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder='Product name'
          />
        </div>

        <div className='form-group mb-3'>
          <label className='form-label gap-1 px-1 text-sm'>Category</label>
          <input
            className='input-base rounded-lg'
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            placeholder='Category (optional)'
          />
        </div>

        {siteConfig.withProductDescription && (
          <div className='form-group gap-1 mb-1'>
            <label className='form-label px-1 text-sm'>Description</label>
            <textarea
              className='input-base rounded-lg h-auto resize-y'
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              placeholder='Product description'
              rows={2}
            />
          </div>
        )}

        <div className='grid gap-2 grid-cols-[1fr_1fr] mb-1'>
          <div className='form-group gap-1'>
            <label className='form-label px-1 text-sm'>
              Buying Price ({currency}) *
            </label>
            <input
              type='number'
              className='input-base rounded-lg h-11'
              value={form.buyingPrice}
              onChange={(e) =>
                setForm({ ...form, buyingPrice: e.target.value })
              }
              placeholder='0.00'
              min='0'
            />
          </div>
          <div className='form-group gap-1'>
            <label className='form-label px-1 text-sm'>
              Selling Price ({currency}) *
            </label>
            <input
              type='number'
              className='input-base rounded-lg h-11'
              value={form.sellingPrice}
              onChange={(e) =>
                setForm({ ...form, sellingPrice: e.target.value })
              }
              placeholder='0.00'
              min='0'
            />
          </div>
        </div>

        {/* Live profit preview */}
        {Number(form.buyingPrice) > 0 && Number(form.sellingPrice) > 0 && (
          <div className='flex flex-wrap gap-2 -mt-2 mb-1'>
            <span
              className={`badge ${profit >= 0 ? 'badge-success' : 'badge-danger'}`}>
              Profit: {currency}
              {profit.toLocaleString()}
            </span>
            <span className='badge badge-pink'>Margin: {margin}%</span>
          </div>
        )}

        {!siteConfig.multiBranchStock && (
          <div className='grid gap-2 grid-cols-[1fr_1fr] mb-1'>
            <div className='form-group gap-1'>
              <label className='form-label px-1 text-sm'>Stock *</label>
              <input
                type='number'
                className='input-base rounded-lg'
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                placeholder='0'
                min='0'
              />
            </div>
            <div className='form-group gap-1'>
              <label className='form-label px-1 text-sm'>Restock Point</label>
              <input
                className='input-base rounded-lg'
                type='number'
                value={form.reorder}
                onChange={(e) => setForm({ ...form, reorder: e.target.value })}
                placeholder='0'
              />
            </div>
          </div>
        )}

        <div className='form-group gap-1 mb-1'>
          <label className='form-label px-1'>Branch *</label>
          {branches?.length && (
            <div className='flex gap-2 flex-wrap items-center'>
              {siteConfig.multiBranchStock ?
                branches.map((b) => (
                  <button
                    type='button'
                    className='w-fit p-0.5 px-3 rounded-lg text-sm capitalize text-center cursor-pointer'
                    style={{
                      border:
                        !form.branchId.includes(b.id) ?
                          '1px solid var(--accent-deep)'
                        : 'none',
                      background:
                        form.branchId.includes(b.id) ?
                          'var(--accent-deep)'
                        : 'var(--bg-surface)',
                      color:
                        form.branchId.includes(b.id) ?
                          'white'
                        : 'var(--pink-700)',
                    }}
                    onClick={() => {
                      if (form.branchId.includes(b.id)) {
                        const editedForm = { ...form };
                        const filtered = editedForm.branchId.filter(
                          (br) => br !== b.id,
                        );
                        editedForm.branchId = [];
                        editedForm.branchId.push(...filtered);

                        setForm({ ...editedForm });
                      } else {
                        if (form.branchId.length >= 8) {
                          toast.error(
                            'Products can be stocked in up to 8 branches at a time',
                          );
                          return;
                        }
                        setForm({
                          ...form,
                          branchId: [...form.branchId, b.id],
                        });
                      }
                    }}
                    key={b.id}>
                    {b.name}
                  </button>
                ))
              : <select
                  className='input-base'
                  onChange={(e) =>
                    setForm({ ...form, branchId: [e.target.value] })
                  }>
                  <option value=''>Select branch...</option>
                  {branches.map((b) => (
                    <option
                      value={b.id}
                      key={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              }
            </div>
          )}
        </div>

        <div className='grid grid-cols-[1fr_1fr] gap-1 my-1.5'>
          {siteConfig.multiBranchStock &&
            form.branchId.map((id) => {
              const branch = branches?.find((item) => item.id === id);
              return (
                <div
                  className='form-group gap-1 mb-1'
                  key={id}>
                  <label className='form-label px-1 text-sm'>
                    {branch?.name || id} stock *
                  </label>
                  <input
                    type='number'
                    className='input-base rounded-lg'
                    min='0'
                    value={stockByBranch[id] ?? ''}
                    onChange={(e) =>
                      setStockByBranch((current) => ({
                        ...current,
                        [id]: e.target.value,
                      }))
                    }
                    placeholder='0'
                    aria-label={`Initial stock for ${branch?.name || id}`}
                  />
                </div>
              );
            })}
        </div>

        {siteConfig.multiBranchStock && (
          <div className='form-group gap-1 mb-1'>
            <label className='form-label px-1 text-sm'>Restock Point</label>
            <input
              className='input-base rounded-lg'
              type='number'
              min='0'
              max={
                form.branchId.length ?
                  Math.min(
                    ...form.branchId.map(
                      (id) => Number(stockByBranch[id] ?? form.stock) || 0,
                    ),
                  )
                : undefined
              }
              value={form.reorder}
              onChange={(e) => setForm({ ...form, reorder: e.target.value })}
              placeholder='0'
            />
          </div>
        )}
        <motion.button
          type='submit'
          className='btn btn-primary h-10'
          style={{ width: '70%', marginTop: 15, placeSelf: 'center' }}
          disabled={disableBtn}
          whileTap={{ scale: 0.97 }}>
          {loading ?
            <span className='spinner' />
          : 'Add'}
        </motion.button>
      </div>
    </motion.form>
  );
}
