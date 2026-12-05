'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  LayoutDashboard,
  Package,
  UserCircle,
  Receipt,
  LogOut,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { useSessionStore } from '@/store/sessionStore';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePushSubscription } from '@/lib/hooks/usePushSubscription';
import { siteConfig } from '@/lib/site-config';
import canAccessPage from '@/lib/auth/access';
import { clearMockSession } from '@/lib/services/mock-store';

import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase/client';
import { toastError } from '@/lib/error-handler';

const navItems = [
  { href: '/admin/home', icon: LayoutDashboard, label: 'Overview' },
  { href: '/admin/inventory', icon: Package, label: 'Inventory' },
  { href: '/admin/history', icon: Receipt, label: 'Sales' },
  { href: '/admin/profile', icon: UserCircle, label: 'Admin' },
];

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, _hasHydrated } = useSessionStore();
  const [mounted, setMounted] = useState(false);
  const isAdmin = user?.role === 'admin' || user?.role === 'developer';
  const visibleNavItems = navItems.filter((item) => {
    if (item.href === '/admin/worker' && !siteConfig.branding.hasWorkers)
      return false;
    if (user?.role === 'developer' || user?.access === 'admin-all') return true;
    if (item.href === '/admin/home') return user?.access === 'admin-stats';
    if (item.href === '/admin/inventory')
      return user?.access === 'admin-inventory';
    if (item.href === '/admin/history') return user?.access === 'admin-sales';
    return false;
  });
  usePushSubscription(isAdmin && siteConfig.webPush === true);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!_hasHydrated) return;

    if (!user) {
      router.replace('/login');
    } else if(user.role !== 'admin' && user.role !== 'developer') {
      
      router.replace('/staff/home');
    }
  }, [user, router, _hasHydrated]);

  useEffect(() => {
    if (!_hasHydrated || !user || !isAdmin) return;
    if (!canAccessPage(user, pathname, false)) {
      router.replace(
        user.role === 'developer' || user.access === 'admin-all' ? '/admin/home'
        : user.access === 'admin-inventory' ? '/admin/inventory'
        : user.access === 'admin-sales' ? '/admin/history'
        : '/admin/home',
      );
    }
  }, [user, pathname, isAdmin, router, _hasHydrated]);

  const showBottomTab = !user?.access?.includes('view');

  useEffect(() => {
    if (!_hasHydrated || !user || siteConfig.useMock) return;
    const verify = async () => {
      try {
        const res = await fetch('/api/auth/verify-device', {
          cache: 'no-store',
        });
        if (!res.ok) {
          useSessionStore.getState().clearSession();
          router.replace('/login');
          return;
        }
        const data = await res.json();
        if (data.user) useSessionStore.getState().setUser(data.user);
      } catch {
        /* Keep the current view during a transient connection failure. */
      }
    };
    void verify();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void verify();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user?.uid, _hasHydrated, router]);

  if (
    !mounted ||
    !_hasHydrated ||
    !user ||
    (user.role !== 'admin' && user.role !== 'developer')
  ) {
    return (
      <div className='auth-container'>
        <div
          className='spinner spinner-lg'
          style={{ color: 'var(--accent)' }}
        />
      </div>
    );
  }

  const handleLogout = async () => {
    const confirmIt = confirm('Are you sure you want to logout?');

    if (confirmIt) {
      try {
        if (!siteConfig.useMock) {
          if ((siteConfig.Db2Use || 1) < 2) await signOut(auth);
          await fetch('/api/auth/logout', { method: 'POST' }).catch(
            () => undefined,
          );
        }
      } catch (err) {
        toastError(err, 'Logout failed');
      } finally {
        clearMockSession();
        useSessionStore.getState().clearSession();
        router.push('/login');
      }
    }
  };

  return (
    <div className='admin-shell'>
      {/* Sidebar (desktop) */}
      <aside className='admin-sidebar'>
        <div style={{ padding: '0 20px 24px' }}>
          <h3
            className='gradient-text'
            style={{ fontSize: '1.125rem' }}>
            {siteConfig.branding.name}
          </h3>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            Admin Panel
          </p>
        </div>
        <motion.nav
          style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {visibleNavItems.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(item.href + '/');
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sidebar-item ${active ? 'active' : ''}`}>
                <Icon size={19} /> {item.label}
              </Link>
            );
          })}

          {user.access !== 'admin-all' && (
            <div
              className='sidebar-item'
              onClick={handleLogout}>
              <LogOut size={16} />
              Logout
            </div>
          )}
        </motion.nav>
      </aside>

      {/* Main content */}
      <motion.main
        className='admin-main'
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25 }}>
        {children}
      </motion.main>

      {/* Bottom tab bar (mobile) */}
      {showBottomTab && (
        <motion.nav
          className='tab-bar max-w-[350px] w-fit  px-2'
          initial={{ opacity: 0, scale: 0.5, y: 10 }}
          exit={{ opacity: 0, scale: 0.5, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}>
          {visibleNavItems.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(item.href + '/');
            const Icon = item.icon;
            return (
              <Link
                aria-disabled={!canAccessPage(user, item.href, false)}
                key={item.href}
                href={item.href}
                style={{
                  paddingInline:
                    user.access !== 'admin-all' ? '25px' : undefined,
                }}
                className={`tab-item ${active ? 'active' : ''}`}>
                <Icon size={20} /> {item.label}
              </Link>
            );
          })}

          {user.access !== 'admin-all' && (
            <button
              className='tab-item'
              onClick={handleLogout}>
              <LogOut size={16} />
              Logout
            </button>
          )}
        </motion.nav>
      )}

      <style>{`
        @media (min-width: 768px) {
          .admin-shell > .tab-bar { display: none !important; }
        }
      `}</style>
    </div>
  );
}
