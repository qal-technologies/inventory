'use client';
import { motion } from 'framer-motion';
import type { Product } from '@/lib/firebase/converters';
import { useCartStore } from '@/store/cartStore';
import { ShoppingBag, ShoppingBasket } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { siteConfig } from '@/lib/site-config';

interface Props {
  product: Product;
  index?: number;
  viewOnly: boolean;
}

export default function ProductCard({ product, index = 0, viewOnly }: Props) {
  const addItem = useCartStore((s) => s.addItem);
  const items = useCartStore((s) => s.items);
  const [added, setAdded] = useState(false);
  const outOfStock = product.stock <= 0;
  const currency = siteConfig.branding.currencySymbol || '₦';

  // Current qty already in cart for this product
  const cartItem = items.find((i) => i.product.id === product.id);
  const inCartQty = cartItem?.qty ?? 0;
  const isAtMax = inCartQty >= product.stock;

  const handleAdd = () => {
    if (outOfStock) return;
    const result = addItem(product);
    if (!result.success) {
      toast.error(result.message || 'Cannot add more', {
        icon: '⚠️',
        id: `stock-${product.id}`,
      });
      return;
    }
    setAdded(true);
    setTimeout(() => setAdded(false), 900);
  };

  const stockLabel = () => {
    if (outOfStock) return 'Out of stock';
    if (isAtMax) return `${inCartQty} in cart (max)`;
    return null;
  };

  const stockBadgeClass =
    outOfStock ? 'badge-danger'
    : isAtMax ? 'badge-warning'
    : 'badge-success';

  return (
    <motion.div
      className='product-card w-full flex-1 relative group h-fit'
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.3 }}
      whileHover={{ y: -4 }}>
      {product.imageUrl && siteConfig.imageUpload ?
        <img
          src={product.imageUrl}
          alt={product.name}
          className='product-img'
          loading='lazy'
        />
      : <div className='product-img flex items-center justify-center group-hover:border-b group-hover:border-primary/50'>
          <ShoppingBasket
            size={'40%'}
            color='var(--pink-300)'
          />
        </div>
      }
      <div className='product-info'>
        <div className='flex items-start gap-1 w-full justify-between'>
          <p
            style={{
              fontSize: '0.87rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              lineHeight: 1.3,
            }}>
            {product.name}
          </p>
          <div className='flex items-center p-1 rounded-full bg-brand-secondary h-5 w-fit justify-center text-white text-sm'>
            {product.stock}
          </div>
        </div>

        <p
          style={{
            fontSize: '0.85rem',
            fontWeight: 700,
            color: 'var(--accent-deep)',
            marginBottom: 2,
          }}>
          {currency}
          {product.sellingPrice.toLocaleString()}
        </p>
        {stockLabel() !== null && (
          <span
            className={`badge ${stockBadgeClass}`}
            style={{ fontSize: '0.7rem' }}>
            {stockLabel()}
          </span>
        )}

        {siteConfig.withProductDescription && (
          <p
            className='line-clamp-3 text-xs text-muted'
            style={{
              fontSize: '0.75rem',
              color: 'var(--text-muted)',
              marginBottom: 5,
            }}>
            {product.description}
          </p>
        )}

        {!viewOnly && (
          <motion.button
            className='btn btn-primary btn-sm'
            style={{
              width: '100%',
              marginTop: 12,
              borderRadius: 'var(--radius-xl)',
              opacity: outOfStock || isAtMax ? 0.65 : 1,
            }}
            onClick={handleAdd}
            disabled={outOfStock || isAtMax}
            whileTap={{ scale: outOfStock || isAtMax ? 1 : 0.95 }}>
            {added ?
              'Added ✓'
            : outOfStock ?
              'Unavailable'
            : isAtMax ?
              'Cart Full'
            : 'Add to Cart'}
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}
