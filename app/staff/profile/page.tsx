'use client';

import { useRouter } from 'next/navigation';
import { useSessionStore } from '@/store/sessionStore';
import { useCartStore } from '@/store/cartStore';
import { motion } from 'framer-motion';
import { User, MapPin, LogOut, RefreshCcw, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase/client';
import { siteConfig } from '@/lib/site-config';
import canAccessPage from '@/lib/auth/access';
import { clearMockSession } from '@/lib/services/mock-store';
import Link from 'next/link';
import { useEffect, useState } from 'react';

export default function StaffProfilePage() {
  const router = useRouter();
  const { user, branchName, worker } = useSessionStore();
  const clearCart = useCartStore((s) => s.clearCart);

  const [dbClickCount, setDbClickCount] = useState(0);

  const handleLogout = async () => {
    const confirmIt = confirm('Are you sure you want to logout?');

    if (confirmIt) {
      try {
        if (!siteConfig.useMock) {
          await signOut(auth);
          await fetch('/api/auth/logout', { method: 'POST' });
        }
        router.replace('/login');
        toast.success('Logged out');
      } catch {
        router.replace('/login');
        toast.error('Logout failed');
      } finally {
        clearMockSession();
        clearCart();
        useSessionStore.getState().clearSession();
      }
    }
  };

  if (!canAccessPage(user, '/staff/profile')) return null;

  //easter-egg
  useEffect(() => {
    if (dbClickCount === 10) window.open(siteConfig.branding.developer.url);
  }, [dbClickCount, router]);

  return (
    <motion.div
      className=' sm:place-items-center flex flex-col sm:items-center justify-center w-full'
      style={{ padding: '16px 16px 80px' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}>
      <h2 style={{ marginBottom: 20 }}>My Profile</h2>

      {/* User info card */}
      <div
        className='glass w-full max-w-xl'
        style={{
          padding: 20,
          marginBottom: 16,
          borderRadius: '30px',
          position: 'relative',
        }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            marginBottom: 16,
          }}>
          <div
            onDoubleClick={() => setDbClickCount(dbClickCount + 1)}
            style={{
              width: 52,
              height: 52,
              borderRadius: 'var(--radius-full)',
              background:
                'linear-gradient(135deg, var(--pink-300), var(--pink-500))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <User
              size={24}
              color='#fff'
            />
          </div>

          <div>
            <p style={{ fontWeight: 700, fontSize: '1.0625rem' }}>
              {user?.name || 'Staff'}
            </p>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {user?.email}
            </p>
          </div>

          {user?.role === 'developer' && (
            <a
              href='/staff/select-branch'
              target='_self'
              title='Switch Branch'
              style={{
                position: 'absolute',
                top: '10%',
                right: '2%',
                background: 'var(--bg-surface)',
                borderRadius: '20px',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                padding: '6px',
              }}>
              <RefreshCcw size={16} />
            </a>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text-muted)',
            fontSize: '0.875rem',
          }}>
          <MapPin size={16} />
          <span>{branchName || 'No branch selected'}</span>
          <span
            className='badge badge-pink uppercase'
            style={{ marginLeft: 'auto' }}>
            {user?.role}
          </span>
        </div>

        {siteConfig.branding.hasWorkers && (
          <Link
            href='/staff/worker'
            className='btn btn-secondary h-8 gap-1 mt-4 px-2 w-fit justify-center items-center text-brand-secondary font-bold hover:translate-x-1 hover:bg-brand-secondary/5'>
            <span className='w-fit max-w-[120px] truncate text-sm'>
              {worker?.name || 'Worker'}
            </span>
            <ChevronRight size={18} />
          </Link>
        )}
      </div>

      {/* Logout */}
      <motion.button
        className='btn btn-danger place-self-center w-fit px-8 h-10 justify-self-center flex items-center'
        onClick={handleLogout}
        whileTap={{ scale: 0.97 }}>
        <LogOut size={18} /> Sign Out
      </motion.button>
    </motion.div>
  );
}
