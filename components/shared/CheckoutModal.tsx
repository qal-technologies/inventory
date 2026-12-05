'use client';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  CreditCard,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  DollarSign,
  BadgeQuestionMark,
} from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { siteConfig } from '@/lib/site-config';
import { getBranchSession } from '@/lib/auth/session';
import type { AWorker } from '@/lib/firebase/converters';

interface Props {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading: boolean;
  total: number;
  paymentAccount: string;
  paymentBank: string;
  paymentAccountName: string;
  worker?: AWorker;
}

type ModalStep = 'details' | 'confirm';

export default function CheckoutModal({
  open,
  onClose,
  onConfirm,
  loading,
  total,
  paymentAccount,
  paymentBank,
  paymentAccountName,
  worker,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [step, setStep] = useState<ModalStep>('details');
  const currency = siteConfig.branding.currencySymbol || '₦';

  const handleCopy = () => {
    navigator.clipboard.writeText(paymentAccount);
    setCopied(true);
    toast.success('Account number copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleClose = () => {
    setStep('details'); // always reset step on close
    onClose();
  };

  const handleConfirm = () => {
    setStep('details'); // reset for next time
    onConfirm();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className='modal-backdrop'
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}>
          <motion.div
            className='modal-panel border-none shadow-md'
            onClick={(e) => e.stopPropagation()}
            initial={{ y: '100%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}>
            <div className='modal-header'>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {step === 'details' ?
                  <CreditCard
                    size={30}
                    color='var(--accent-deep)'
                  />
                : <CheckCircle2
                    size={30}
                    color='var(--success)'
                  />
                }
                {step === 'details' ? 'Checkout' : 'Confirmation'}
              </h3>
              <button
                className='btn btn-ghost btn-sm'
                onClick={handleClose}
                style={{ padding: 4 }}>
                <X size={20} />
              </button>
            </div>

            <div
              className='modal-body'
              style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <AnimatePresence mode='wait'>
                {step === 'details' ?
                  <motion.div
                    key='details'
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 20,
                    }}>
                    {/* Amount */}
                    <div style={{ textAlign: 'center', padding: '5px 0' }}>
                      <p
                        className='text-xs uppercase'
                        style={{
                          color: 'var(--text-muted)',
                        }}>
                        Total
                      </p>
                      <p
                        style={{
                          fontSize: '1.8rem',
                          fontWeight: 800,
                          color: 'var(--accent-deep)',
                        }}>
                        {currency}
                        {total.toLocaleString()}
                      </p>
                    </div>

                    {/* Payment Details Card */}
                    <div className='border-t border-border flex flex-col gap-2 p-4 py-5 bg-[rgba(240, 240, 240, 0.9)]'>
                      <div>
                        <p
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                            marginBottom: 2,
                          }}>
                          Account Number
                        </p>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                          }}>
                          <p
                            style={{
                              fontWeight: 700,
                              fontSize: '1.125rem',
                              letterSpacing: '0.05em',
                            }}>
                            {paymentAccount || '-'}
                          </p>
                          {paymentAccount && (
                            <button
                              onClick={handleCopy}
                              className='btn btn-ghost btn-sm hidden'
                              style={{ padding: 4 }}>
                              {copied ?
                                <Check
                                  size={16}
                                  color='var(--success)'
                                />
                              : <Copy size={16} />}
                            </button>
                          )}
                        </div>
                      </div>
                      <div>
                        <p
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                            marginBottom: 2,
                          }}>
                          Bank Name
                        </p>
                        <p style={{ fontWeight: 600 }}>
                          {paymentBank || 'Not set'}
                        </p>
                      </div>
                      <div>
                        <p
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--text-muted)',
                            marginBottom: 2,
                          }}>
                          Account Name
                        </p>
                        <p style={{ fontWeight: 600 }}>
                          {paymentAccountName || 'Not set'}
                        </p>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className='flex items-center justify-center gap-1.5 pt-2 flex-wrap w-full'>
                      <button
                        className='btn btn-secondary w-full sm:max-w-[30%] h-11 text-sm'
                        onClick={handleClose}
                        disabled={loading}>
                        Cancel
                      </button>
                      <motion.button
                        className='btn btn-primary w-full sm:max-w-[300px] h-12 text-sm'
                        onClick={() => {
                          setStep('confirm');
                        }}
                        disabled={loading}
                        whileTap={{ scale: 0.97 }}>
                        Accept
                      </motion.button>
                    </div>
                  </motion.div>
                : <motion.div
                    key='confirm'
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      alignItems: 'center',
                      textAlign: 'center',
                    }}>
                    {/* Confirmation icon */}
                    <motion.div
                      initial={{ scale: 0.1, opacity: 0.2 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ opacity: 0, scale: 0 }}
                      style={{
                        width: 70,
                        height: 70,
                        borderRadius: '50%',
                        background: 'rgba(16, 185, 129, 0.12)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      <BadgeQuestionMark
                        size={36}
                        color='var(--success)'
                      />
                    </motion.div>

                    <div>
                      <p
                        style={{
                          fontWeight: 700,
                          fontSize: '1.4rem',
                          marginBottom: 8,
                        }}>
                        Confirm Sale?
                      </p>
                      <p
                        style={{
                          color: 'var(--text-muted)',
                          fontSize: '0.88rem',
                          lineHeight: 1.5,
                        }}>
                        {worker ? worker.name : 'Hey'}, are you sure that
                        payment of{' '}
                        <strong style={{ color: 'var(--accent-deep)' }}>
                          {currency}
                          {total.toLocaleString()}
                        </strong>{' '}
                        has been received from the customer?
                      </p>
                    </div>

                    <div className='flex items-center justify-center gap-1.5 mt-6 flex-wrap w-full'>
                      <button
                        className='btn btn-secondary w-full sm:max-w-[30%] h-11 text-sm'
                        onClick={() => setStep('details')}
                        disabled={loading}>
                        Recheck
                      </button>
                      <motion.button
                        className='btn btn-primary w-full sm:max-w-[300px] h-12 text-sm bg-[var(--success)]'
                        style={{
                          background: 'var(--success)',
                        }}
                        onClick={handleConfirm}
                        disabled={loading}
                        whileTap={{ scale: 0.97 }}>
                        {loading ?
                          <span className='spinner' />
                        : <>
                            <CheckCircle2
                              size={16}
                              style={{ display: 'inline', marginRight: 6 }}
                            />
                            Confirm
                          </>
                        }
                      </motion.button>
                    </div>
                  </motion.div>
                }
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
