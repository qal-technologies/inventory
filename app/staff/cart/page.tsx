'use client';
import { useState, useRef } from 'react';
import { useCartStore } from '@/store/cartStore';
import { useSessionStore } from '@/store/sessionStore';
import CartItem from '@/components/shared/CartItem';
import CheckoutModal from '@/components/shared/CheckoutModal';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingBag, Percent, DollarSign, AlertTriangle } from 'lucide-react';
import { createSale } from '@/lib/services/sales';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { toastError } from '@/lib/error-handler';
import { fetchBranchById } from '@/lib/services/branches';
import { siteConfig } from '@/lib/site-config';
import { productCache } from '@/lib/cache/productCache';
import canAccessPage from '@/lib/auth/access';

export default function StaffCartPage() {
  const {
    items,
    discount,
    discountType,
    setDiscount,
    setDiscountType,
    subtotal,
    discountAmount,
    total,
    clearCart,
    hasStockIssues,
  } = useCartStore();
  const { branchId, branchName, user, worker } = useSessionStore();

  const queryClient = useQueryClient();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const pendingSaleRef = useRef<{
    signature: string;
    requestId: string;
  } | null>(null);

  const [paymentInfo, setPaymentInfo] = useState({
    account: '',
    bank: '',
    name: '',
  });

  const currency = siteConfig.branding.currencySymbol || '₦';

  const stockIssues = hasStockIssues();

  const handleProceed = async () => {
    if (!items.length) return toast.error('Cart is empty');
    if (!branchId) return toast.error('No branch selected');
    if (siteConfig.branding.hasWorkers && !worker?.id)
      return toast.error('Select your worker profile before accepting payment');
    if (stockIssues)
      return toast.error(
        'Some items exceed available stock. Please adjust quantities.',
      );

    setLoading(true);
    try {
      // Real-time stock verification from database
      const currentProducts = productCache.get(`products:${branchId}`);
      const issues = items.filter((item) => {
        const latest = currentProducts?.find(
          (product) => product.id === item.product.id,
        );
        return item.qty > (latest?.stock ?? item.product.stock);
      });
      if (issues.length)
        return toast.error(
          `Stock changed! Insufficient quantity for: ${issues.map((i) => i.product.name).join(', ')}`,
        );
    } catch (err) {
      console.error('Stock verification failed', err);
    } finally {
      setLoading(false);
    }

    // Fetch payment info for branch
    {
      const branchDoc = await fetchBranchById(branchId);
      if (branchDoc) {
        setPaymentInfo({
          account: branchDoc.paymentAccount || '',
          bank: branchDoc.paymentBank || '',
          name: branchDoc.paymentAccountName || '',
        });
      }
    }
    setCheckoutOpen(true);
  };

  const handleConfirmSale = async () => {
    if (!branchId || !branchName) return;
    setLoading(true);
    try {
      const requestData = {
        items: items.map((i) => ({ productId: i.product.id, qty: i.qty })),
        branchId,
        discount,
        discountType,
      };
      const signature = JSON.stringify(requestData);
      if (
        !pendingSaleRef.current ||
        pendingSaleRef.current.signature !== signature
      )
        pendingSaleRef.current = { signature, requestId: crypto.randomUUID() };
      await createSale({
        items: requestData.items,
        discount,
        discountType,
        branchId: branchId,
        branchName: branchName,
        requestId: pendingSaleRef.current.requestId,
      });
      pendingSaleRef.current = null;
      clearCart();
      setCheckoutOpen(false);
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });

      toast.success('Sale completed! 🎉');
    } catch (err: unknown) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };

  if (!canAccessPage(user, '/staff/cart')) return null;

  return (
    <motion.div
      style={{ padding: '16px 16px 0', maxWidth: '100vw' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}>
      <h2
        style={{ marginBottom: 14 }}
        className='sm:text-center'>
        Your Cart
      </h2>

      {items.length === 0 ?
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className='flex items-center flex-col text-center text-[var(--text-muted)]'
          style={{
            padding: '60px 20px',
          }}>
          <ShoppingBag
            size={48}
            color='var(--pink-200)'
            style={{ marginBottom: 12 }}
          />
          <p>Your cart is empty</p>
          <p style={{ fontSize: '0.85rem', opacity: 0.8 }}>
            Add products from the home page
          </p>
        </motion.div>
      : <div className='flex flex-row flex-wrap items-start justify-evenly gap-4 w-full'>
          {/* Cart items */}
          <div className='p-1 bg-[rgba(255,255,255,0.5)] backdrop-blur-md rounded-xl border border-border w-full max-w-[650px] flex flex-col gap-1'>
            <AnimatePresence mode='popLayout'>
              {items.map((item, i) => (
                <CartItem
                  key={item.product.id}
                  item={item}
                  index={i}
                />
              ))}
            </AnimatePresence>
          </div>

          {/* Summary */}
          <div className='rounded-xl border border-border p-3 px-6 rounded-xl max-w-[600px] w-full bg-[rgba(255,255,255,0.9)]'>
            {/* Stock warning banner */}
            {stockIssues && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 14px',
                  background: 'rgba(245, 158, 11, 0.1)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--warning)',
                  marginBottom: 12,
                  fontSize: '0.8125rem',
                  color: 'var(--warning)',
                  fontWeight: 600,
                }}>
                <AlertTriangle size={15} />
                Some items exceed available stock
              </motion.div>
            )}

            <div className='summary-row'>
              <span style={{ color: 'var(--text-muted)' }}>Subtotal</span>
              <span style={{ fontWeight: 600 }}>
                {currency}
                {subtotal().toLocaleString()}
              </span>
            </div>

            {/* Discount */}
            <div
              className='summary-row'
              style={{ flexWrap: 'wrap', gap: 8 }}>
              <span
                style={{
                  color: 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}>
                Discount
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type='number'
                  className='input-base'
                  min='0'
                  max={discountType === 'flat' ? subtotal() : 100}
                  style={{
                    width: 80,
                    height: 30,
                    padding: '6px 10px',
                    fontSize: '0.87rem',
                    textAlign: 'center',
                  }}
                  value={discount || ''}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  placeholder='0'
                />
                <div style={{ display: 'flex', gap: 2 }}>
                  <button
                    className={`btn btn-sm ${discountType === 'flat' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      padding: '4px 8px',
                      borderRadius: 'var(--radius-sm) 0 0 var(--radius-sm)',
                    }}
                    onClick={() => setDiscountType('flat')}>
                    <DollarSign size={14} />
                  </button>
                  <button
                    className={`btn btn-sm ${discountType === 'percent' ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
                    }}
                    onClick={() => setDiscountType('percent')}>
                    <Percent size={14} />
                  </button>
                </div>
                <span
                  style={{
                    fontSize: '0.8125rem',
                    color: 'var(--danger)',
                    fontWeight: 600,
                    marginLeft: 8,
                  }}>
                  -{currency}
                  {discountAmount().toLocaleString()}
                </span>
              </div>
            </div>

            <div className='summary-row total'>
              <span>Total</span>
              <span>
                {currency}
                {total().toLocaleString()}
              </span>
            </div>

            <motion.button
              className='btn btn-primary'
              style={{
                width: '100%',
                marginTop: 16,
                padding: '14px 24px',
                opacity: stockIssues ? 0.6 : 1,
                fontSize: '0.85rem',
              }}
              onClick={handleProceed}
              disabled={stockIssues}
              whileTap={{ scale: stockIssues ? 1 : 0.97 }}>
              {stockIssues ? '⚠️ Fix Issues' : 'Proceed'}
            </motion.button>
          </div>
        </div>
      }

      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onConfirm={handleConfirmSale}
        loading={loading}
        total={total()}
        paymentAccount={paymentInfo.account}
        paymentBank={paymentInfo.bank}
        paymentAccountName={paymentInfo.name}
        worker={worker}
      />
    </motion.div>
  );
}
