'use client';
import { motion } from 'framer-motion';
import { useCartStore, type CartItem as CartItemType } from '@/store/cartStore';
import {
  Minus,
  Plus,
  Trash2,
  Package,
  AlertTriangle,
  ShoppingBag,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { siteConfig } from '@/lib/site-config';

interface Props {
  item: CartItemType;
  index?: number;
}

export default function CartItem({ item, index }: Props) {
  const updateQty = useCartStore((s) => s.updateQty);
  const removeItem = useCartStore((s) => s.removeItem);
  const currency = siteConfig.branding.currencySymbol || '₦';
  const maxQty = item.product.stock;
  const isAtMax = item.qty >= maxQty;

  const handleIncrease = () => {
    const result = updateQty(item.product.id, item.qty + 1);
    if (!result.success && result.message) {
      toast.error(result.message, {
        icon: '⚠️',
        id: `stock-${item.product.id}`,
      });
    }
  };

  const handleDecrease = () => {
    updateQty(item.product.id, item.qty - 1);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 10, height: 0 }}
      transition={{ duration: (index || 1) * 0.25 }}
      className='flex gap-2 p-1 pr-2 items-center flex-wrap justify-between overflow-hidden w-full rounded-lg'
      style={{
        borderColor: `${isAtMax ? 'var(--warning)' : 'var(--pink-100)'}`,
        backgroundColor: isAtMax ? 'rgba(245, 158, 11, 0.04)' : 'transparent',
      }}>
      <div className='flex gap-1'>
        {/* Image */}
        <div className='w-10 h-10 rounded-md overflow-hidden shrink-0 bg-[var(--pink-50)] flex items-center justify-center'>
          {item.product.imageUrl ?
            <img
              src={item.product.imageUrl}
              alt={item.product.name}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          : <ShoppingBag
              size={20}
              color='var(--pink-300)'
            />
          }
        </div>

        {/* Info */}
        <div className='flex-1 min-w-0'>
          <p
            className='truncate text-sm font-bold text-text-primary nowrap overflow-hidden line-clamp-2 break-all flex'
            style={{
              textOverflow: 'ellipsis',
            }}>
            {item.product.name}
          </p>
          <p
            style={{
              fontSize: '0.8rem',
              fontWeight: 600,
              color: 'var(--accent-deep)',
            }}>
            {currency}
            {item.product.sellingPrice.toLocaleString()}
          </p>
          {isAtMax && (
            <p className='text-xs text-warning flex items-center gap-1 mt-0.5'>
              <AlertTriangle size={10} /> Max stock reached
            </p>
          )}
        </div>
      </div>

      <div className='flex gap-2 items-center'>
        {/* Qty Controls */}
        <div className='flex items-center gap-1 mr-1'>
          <motion.button
            whileTap={{ scale: 0.85 }}
            onClick={handleDecrease}
            className='btn btn-secondary w-8 h-8 rounded-full'>
            <Minus size={14} />
          </motion.button>
          <span
            className='font-bold text-sm text-center min-w-5'
            style={{
              color: isAtMax ? 'var(--warning)' : 'var(--text-primary)',
            }}>
            {item.qty}
          </span>
          <motion.button
            whileTap={{ scale: 0.85 }}
            onClick={handleIncrease}
            disabled={isAtMax}
            className='btn btn-primary w-8 h-8 rounded-full'
            style={{
              opacity: isAtMax ? 0.5 : 1,
            }}>
            <Plus size={14} />
          </motion.button>
        </div>

        {/* Remove */}
        <motion.button
          whileTap={{ scale: 0.85 }}
          onClick={() => removeItem(item.product.id)}
          className='btn btn-ghost btn-sm p-2 text-site-danger'
          style={{  color: 'var(--danger)' }}>
          <Trash2 size={16} />
        </motion.button>
      </div>
    </motion.div>
  );
}
