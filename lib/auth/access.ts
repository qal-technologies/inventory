import type { SessionPayload } from './session';

export default function canAccessPage(
  user?: SessionPayload | null,
  route?: string,
  replace: boolean = true,
) {
  if (!user || !user?.email) return false;

  const toRoute = (route?.trim() ?? window.location.pathname).split('?')[0];
  const adminDestination =
    user.access === 'admin-inventory' ? '/admin/inventory'
    : user.access === 'admin-sales' ? '/admin/history'
    : '/admin/home';

  const isDev = user.role === 'developer';
  const fullAccess =
    isDev || (user.role === 'admin' && user.access === 'admin-all');

  if (isDev) return true;

  if (toRoute.startsWith('/admin')) {
    if (user.role !== 'admin') return false;
    if (fullAccess) return true;

    const allowed =
      user.access === 'admin-stats' ? toRoute === '/admin/home'
      : user.access === 'admin-inventory' ?
        toRoute === '/admin/inventory' ||
        toRoute.startsWith('/admin/inventory/')
      : user.access === 'admin-sales' ? toRoute === '/admin/history'
      : false;

    if (!allowed && replace && typeof window !== 'undefined')
      window.location.replace(adminDestination);

    return allowed;
  } else if (toRoute.startsWith('/staff')) {
    if (fullAccess) return true;
    if (user.role !== 'staff') return false;
    if (user.access === 'staff-all') return true;

    const allowed =
      user.access === 'staff-view' &&
      (toRoute === '/staff/home' || toRoute === '/staff/select-branch');

    if (!allowed && replace && typeof window !== 'undefined')
      window.location.replace('/staff/home');
    return allowed;
  }

  return false;
}
