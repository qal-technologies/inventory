'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowLeft, ImagePlus } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Product } from '@/lib/firebase/converters';
import { fetchBranches } from '@/lib/services/branches';
import { uploadProductImage } from '@/lib/cloudinary';
import { siteConfig } from '@/lib/site-config';
import { mockProduct, mockUpdateProductGroup } from '@/lib/services/mock-store';
import { productCache } from '@/lib/cache/productCache';
import canAccessPage from '@/lib/auth/access';
import { useSessionStore } from '@/store/sessionStore';

type StockRow = {
  id?: string;
  branchId: string;
  stock: number;
  reorder: number;
};
type ProductEditorData = Product & {
  branchStocks?: StockRow[];
  outOfStockAt?: string | null;
};

export default function EditProductPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;
  const queryClient = useQueryClient();
  const user = useSessionStore((state) => state.user);
  const currency = siteConfig.branding.currencySymbol || '₦';
  const [form, setForm] = useState({
    name: '',
    description: '',
    category: 'General',
    buyingPrice: '',
    sellingPrice: '',
    imageUrl: '',
  });
  const [stocks, setStocks] = useState<StockRow[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [loading, setLoading] = useState(false);
  const { data: branches = [] } = useQuery({
    queryKey: ['branches'],
    queryFn: fetchBranches,
  });
  const { data: product, isLoading } = useQuery<ProductEditorData | null>({
    queryKey: ['admin-product', id],
    queryFn: async () => {
      if (siteConfig.useMock)
        return mockProduct(id) as ProductEditorData | null;
      const response = await fetch(`/api/products/${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Could not load product');
      return response.json() as Promise<ProductEditorData>;
    },
    enabled: !!id,
  });

  useEffect(() => {
    if (!product) return;
    setForm({
      name: product.name || '',
      description: product.description || '',
      category: product.category || 'General',
      buyingPrice: String(product.buyingPrice ?? 0),
      sellingPrice: String(product.sellingPrice ?? 0),
      imageUrl: product.imageUrl || '',
    });
    setStocks(
      product.branchStocks?.length ?
        product.branchStocks.map((row) => ({
          ...row,
          stock: Number(row.stock) || 0,
          reorder: Number(row.reorder) || 0,
        }))
      : [
          {
            id: product.id,
            branchId: product.branchId || '',
            stock: Number(product.stock) || 0,
            reorder: Number(product.reorder) || 0,
          },
        ],
    );
    setImagePreview(product.imageUrl || '');
  }, [product]);

  const selectedIds = new Set(stocks.map((row) => row.branchId));
  const updateStock = (
    branchId: string,
    field: 'stock' | 'reorder',
    value: number,
  ) =>
    setStocks((current) =>
      current.map((row) =>
        row.branchId === branchId ? { ...row, [field]: value } : row,
      ),
    );
  const toggleBranch = (branchId: string) =>
    setStocks((current) => {
      if (current.some((row) => row.branchId === branchId))
        return current.length > 1 ?
            current.filter((row) => row.branchId !== branchId)
          : current;
      return [...current, { branchId, stock: 0, reorder: 0 }].slice(0, 8);
    });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim() || !stocks.length)
      return toast.error('Enter a product name and select at least one branch');
    if (
      stocks.some(
        (row) =>
          !Number.isSafeInteger(row.stock) ||
          !Number.isSafeInteger(row.reorder) ||
          row.stock < 0 ||
          row.reorder < 0 ||
          row.reorder > row.stock,
      )
    )
      return toast.error(
        'Each restock point must be no greater than its branch stock',
      );
    setLoading(true);
    try {
      let imageUrl = form.imageUrl;
      if (imageFile && siteConfig.imageUpload)
        imageUrl = await uploadProductImage(imageFile);
      const update = {
        ...form,
        imageUrl,
        sellingPrice: Number(form.sellingPrice),
        buyingPrice: Number(form.buyingPrice),
      };
      if (siteConfig.useMock) mockUpdateProductGroup(id, update, stocks);
      else {
        const response = await fetch(
          `/api/products/${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...update, branchStocks: stocks }),
          },
        );
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || 'Product update failed');
      }
      productCache.invalidate();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-products'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-product', id] }),
      ]);
      toast.success('Product branches updated');
      router.push('/admin/inventory');
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Product update failed',
      );
    } finally {
      setLoading(false);
    }
  };

  if (!canAccessPage(user, '/admin/inventory', false)) return null;
  if (isLoading)
    return (
      <div className='mx-auto grid max-w-2xl gap-4 p-6'>
        <div className='skeleton h-10 w-48' />
        <div className='skeleton h-96' />
      </div>
    );
  if (!product)
    return (
      <div className='glass mx-auto my-10 max-w-2xl p-6'>
        Product not found.
      </div>
    );

  const profit = Number(form.sellingPrice || 0) - Number(form.buyingPrice || 0);
  const margin =
    Number(form.sellingPrice) > 0 ?
      ((profit / Number(form.sellingPrice)) * 100).toFixed(1)
    : '0.0';
  return (
    <motion.main
      className='mx-auto max-w-3xl pb-16'
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}>
      <button
        onClick={() => router.push('/admin/inventory')}
        className='btn btn-secondary btn-sm mb-5 inline-flex items-center gap-2 rounded-lg hover:shadow-sm'>
        <ArrowLeft size={16} />
        Back
      </button>
      <form
        onSubmit={submit}
        className='glass grid gap-5 p-4 sm:p-6 pt-6'>
        <header>
          <h1 className='text-xl font-semibold'>Edit product</h1>
          <p className='text-sm text-[var(--text-muted)]'>
            Shared product details with independent stock for each selected
            branch.
          </p>
        </header>
        <div className='grid gap-4 sm:grid-cols-2'>
          <label className='form-group sm:col-span-2 gap-1'>
            <span className='form-label px-1 text-sm'>Product name *</span>
            <input
              className='input-base'
              required
              maxLength={160}
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
            />
          </label>
          <label className='form-group gap-1'>
            <span className='form-label px-1 text-sm'>
              Buying price ({currency}) *
            </span>
            <input
              className='input-base rounded-lg'
              type='number'
              min='0'
              step='0.01'
              required
              value={form.buyingPrice}
              onChange={(event) =>
                setForm({ ...form, buyingPrice: event.target.value })
              }
            />
          </label>
          <label className='form-group gap-1 mb-1'>
            <span className='form-label px-1 text-sm'>
              Selling price ({currency}) *
            </span>
            <input
              className='input-base rounded-lg'
              type='number'
              min='0'
              step='0.01'
              required
              value={form.sellingPrice}
              onChange={(event) =>
                setForm({ ...form, sellingPrice: event.target.value })
              }
            />
          </label>
          {Number(form.buyingPrice) > 0 && Number(form.sellingPrice) > 0 && (
            <div className='flex flex-wrap gap-2 sm:col-span-2 -mt-2 px-1'>
              <span
                className={`badge ${profit >= 0 ? 'badge-success' : 'badge-danger'}`}>
                Profit {currency}
                {profit.toLocaleString()}
              </span>
              <span className='badge badge-pink'>Margin {margin}%</span>
            </div>
          )}
          <label className='form-group gap-1'>
            <span className='form-label px-1 text-sm'>Category</span>
            <input
              className='input-base rounded-lg'
              value={form.category}
              onChange={(event) =>
                setForm({ ...form, category: event.target.value })
              }
            />
          </label>
          {siteConfig.withProductDescription && (
            <label className='form-group gap-1'>
              <span className='form-label px-1 text-sm'>Description</span>
              <textarea
                className='input-base min-h-24 rounded-lg'
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </label>
          )}
        </div>
        {siteConfig.multiBranchStock && (
          <fieldset className='grid gap-3'>
            <legend className='form-label my-2'>Branches and stock </legend>
            <div className='grid gap-2 sm:grid-cols-2 mb-2'>
              {branches.map((branch) => (
                <label
                  key={branch.id}
                  className='flex cursor-pointer items-center gap-2'>
                  <input
                    type='checkbox'
                    className='accent-[var(---pink-600)]'
                    checked={selectedIds.has(branch.id)}
                    disabled={selectedIds.has(branch.id) && stocks.length === 1}
                    onChange={() => toggleBranch(branch.id)}
                  />
                  <span>{branch.name}</span>
                </label>
              ))}
            </div>
            {stocks.map((row) => {
              const branchName =
                branches.find((branch) => branch.id === row.branchId)?.name ||
                row.branchId;
              return (
                <section
                  key={row.branchId}
                  className='grid gap-1 sm:grid-cols-[1fr_1fr_auto] sm:items-end border-t border-border pt-3 mb-3'>
                  <p className='sm:col-span-3 font-medium'>{branchName}</p>

                  <div className='grid grid-cols-[1fr_1fr] gap-1 my-1'>
                    <label className='form-group gap-1'>
                      <span className='form-label px-1 text-xs'>Stock</span>
                      <input
                        className='input-base rounded-lg'
                        type='number'
                        min='0'
                        step='1'
                        value={row.stock}
                        onChange={(event) =>
                          updateStock(
                            row.branchId,
                            'stock',
                            Number(event.target.value),
                          )
                        }
                      />
                    </label>

                    <label className='form-group gap-1'>
                      <span className='form-label px-1 text-xs'>
                        Restock point
                      </span>
                      <input
                        className='input-base rounded-lg'
                        type='number'
                        min='0'
                        max={row.stock}
                        step='1'
                        value={row.reorder}
                        onChange={(event) =>
                          updateStock(
                            row.branchId,
                            'reorder',
                            Number(event.target.value),
                          )
                        }
                      />
                    </label>
                  </div>
                </section>
              );
            })}
          </fieldset>
        )}
        {!siteConfig.multiBranchStock && stocks[0] && (
          <section className='grid gap-3 sm:grid-cols-2'>
            <label className='form-group'>
              <span className='form-label px-1'>Stock</span>
              <input
                className='input-base rounded-lg'
                type='number'
                min='0'
                step='1'
                value={stocks[0].stock}
                onChange={(event) =>
                  updateStock(
                    stocks[0].branchId,
                    'stock',
                    Number(event.target.value),
                  )
                }
              />
            </label>
            <label className='form-group'>
              <span className='form-label px-1'>Restock point</span>
              <input
                className='input-base rounded-lg'
                type='number'
                min='0'
                max={stocks[0].stock}
                step='1'
                value={stocks[0].reorder}
                onChange={(event) =>
                  updateStock(
                    stocks[0].branchId,
                    'reorder',
                    Number(event.target.value),
                  )
                }
              />
            </label>
          </section>
        )}
        {siteConfig.imageUpload && (
          <label className='form-group'>
            <span className='form-label px-1'>Product image</span>
            <span className='flex items-center gap-3'>
              <input
                className='input-base rounded-lg'
                placeholder='Add Product Image'
                type='file'
                accept='image/*'
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    setImageFile(file);
                    setImagePreview(URL.createObjectURL(file));
                  }
                }}
              />
              <ImagePlus size={20} />
            </span>
            {imagePreview && (
              <img
                src={imagePreview}
                alt='Product preview'
                className='mt-2 h-24 w-24 rounded-lg object-cover shadow-md'
              />
            )}
          </label>
        )}
        <motion.button
          type='submit'
          className='btn btn-primary w-1/2 place-self-center sm:justify-self-end sm:w-1/4 h-10'
          disabled={loading || stocks.length === 0}
          whileTap={{ scale: 0.98 }}>
          {loading ?
            <span className='spinner' />
          : 'Save Edit'}
        </motion.button>
      </form>
    </motion.main>
  );
}
