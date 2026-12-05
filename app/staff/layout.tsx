'use client';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Home, ShoppingCart, UserCircle, LogOut } from 'lucide-react';
import { useCartStore } from '@/store/cartStore';
import { useSessionStore } from '@/store/sessionStore';
import { AnimatePresence, motion } from 'framer-motion';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { siteConfig } from '@/lib/site-config';
import { signOut } from 'firebase/auth';
import { auth } from '@/lib/firebase/client';

import { toastError } from '@/lib/error-handler';
import canAccessPage from '@/lib/auth/access';
import { clearMockSession } from '@/lib/services/mock-store';
import { usePushSubscription } from '@/lib/hooks/usePushSubscription';

const tabs = [
  { href: '/staff/home', icon: Home, label: 'Home' },
  { href: '/staff/cart', icon: ShoppingCart, label: 'Cart' },
  { href: '/staff/profile', icon: UserCircle, label: 'Profile' },
];

export default function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const items = useCartStore((s) => s.items);
  const count = items.reduce((sum, i) => sum + i.qty, 0);
  const { user, _hasHydrated, branchName } = useSessionStore();
  const [mounted, setMounted] = useState(false);

  const fullAccess =
    user?.role === 'developer' ||
    (user?.role === 'admin' && user?.access === 'admin-all') ||
    (user?.role === 'staff' && user?.access === 'staff-all');
  usePushSubscription(user?.role === 'staff' && siteConfig.webPush === true);

  const visibleNavItems = tabs.filter((item) => {
    if (fullAccess) return true;
    if (item.href === '/staff/home') return user?.access === 'staff-view';
    return false;
  });

  const isLogin = pathname.includes('/login');
  const isSelectBranch =
    pathname.includes('/select-branch') || pathname.includes('/staff/worker');
  const hideBar = isLogin || isSelectBranch;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!_hasHydrated) return;

    if (!isLogin) {
      if (!user) {
        router.replace('/login');
      }
    }
  }, [user, isLogin, router, _hasHydrated]);

  useEffect(() => {
    if (!_hasHydrated || !user || isLogin || !pathname.startsWith('/staff/'))
      return;
    if (!canAccessPage(user, pathname, false)) {
      if (
        siteConfig.webPush &&
        !siteConfig.useMock &&
        typeof window !== 'undefined'
      ) {
        window.dispatchEvent(new Event('inventory:enable-push'));
      }

      router.replace('/staff/home');
    } else if (
      pathname !== '/staff/select-branch' &&
      user.role === 'staff' &&
      !useSessionStore.getState().branchId
    )
      router.replace('/staff/select-branch');
  }, [user, pathname, isLogin, router, _hasHydrated]);

  useEffect(() => {
    if (!_hasHydrated || !user || isLogin || siteConfig.useMock) return;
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
        if (data.user) {
          const store = useSessionStore.getState();
          const previous = store.user;
          store.setUser(data.user);
          if (
            previous?.role === 'staff' &&
            previous.branchId !== data.user.branchId &&
            (previous.branchId || data.user.branchId)
          ) {
            store.setBranch(null, null);
            if (data.user.branchId) {
              const assigned = await fetch('/api/auth/branch-key', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ branchId: data.user.branchId }),
              });
              if (assigned.ok) {
                const branch = await assigned.json();
                useSessionStore
                  .getState()
                  .setBranch(data.user.branchId, branch.branchName);
                router.replace('/staff/home');
                return;
              }
            }
            router.replace('/staff/select-branch');
          }
        }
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
  }, [user?.uid, user?.role, user?.branchId, isLogin, _hasHydrated, router]);

  if (!mounted || !_hasHydrated) {
    return (
      <div className='auth-container'>
        <div
          className='spinner spinner-lg'
          style={{ color: 'var(--accent)' }}
        />
      </div>
    );
  }

  if (!isLogin && !user) {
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
    <AnimatePresence mode='popLayout'>
      <div
        className={
          siteConfig.staffAside && !hideBar ?
            'admin-shell staff-aside-shell pb-0'
          : 'page-wrapper pb-0'
        }>
        {siteConfig.staffAside && !hideBar && (
          <aside className='admin-sidebar'>
            <div className='px-6 pb-6'>
              <h3 className='gradient-text text-lg'>
                {siteConfig.branding.name}
              </h3>
              <p className='text-xs text-[var(--text-muted)]'>
                {branchName || 'Staff workspace'}
              </p>
            </div>
            <motion.nav
              aria-label='Staff navigation'
              className='flex flex-col gap-0.5'>
              {visibleNavItems.map((tab) => {
                const Icon = tab.icon;
                const active =
                  pathname === tab.href || pathname.startsWith(`${tab.href}/`);
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    className={`sidebar-item ${active ? 'active' : ''}`}>
                    <Icon size={19} /> {tab.label}
                    {tab.label === 'Cart' && count > 0 ? ` (${count})` : ''}
                  </Link>
                );
              })}

              {user?.access !== 'staff-all' && user?.access !== 'admin-all' && (
                <div
                  className='sidebar-item'
                  onClick={handleLogout}>
                  <LogOut size={16} />
                  Logout
                </div>
              )}
            </motion.nav>
          </aside>
        )}

        {/* Top bar */}
        {!siteConfig.staffAside && !hideBar && (
          <motion.div
            className='top-bar sm:place-self-center sm:text-center px-4'
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.3 }}>
            <div>
              <h4 className='gradient-text text-xl leading-none'>
                {siteConfig.branding.name}
              </h4>
              <p className='text-[0.65rem] text-[var(--text-muted)]'>
                {branchName ?
                  branchName.charAt(0).toUpperCase() +
                  branchName.slice(1) +
                  ' branch'
                : 'No branch'}
              </p>
            </div>
          </motion.div>
        )}

        <div
          className={
            siteConfig.staffAside && !hideBar ? 'admin-main w-full' : 'w-full'
          }>
          {children}
        </div>

        {/* Bottom Tab Bar */}
        {!hideBar && (
          <motion.nav
            className='tab-bar max-w-[350px] w-fit'
            initial={{ opacity: 0, scale: 0.5, y: 10 }}
            exit={{ opacity: 0, scale: 0.5, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}>
            {visibleNavItems.map((tab) => {
              const active = pathname === tab.href;
              const Icon = tab.icon;
              return (
                <Link
                  aria-disabled={!canAccessPage(user, tab.href, false)}
                  key={tab.href}
                  href={tab.href}
                  className={`tab-item ${active ? 'active' : ''}`}>
                  <Icon size={22} />
                  {tab.label}
                  {tab.label === 'Cart' && count > 0 && (
                    <span className='tab-badge'>{count}</span>
                  )}
                </Link>
              );
            })}

            {user?.access !== 'staff-all' && user?.access !== 'admin-all' && (
              <button
                className='tab-item'
                onClick={handleLogout}>
                <LogOut size={16} />
                Logout
              </button>
            )}
          </motion.nav>
        )}
      </div>
    </AnimatePresence>
  );
}
