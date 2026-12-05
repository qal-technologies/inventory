import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, clearSession, setSession } from '@/lib/auth/session';
import { siteConfig } from '@/lib/site-config';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || !session.uid) {
      return NextResponse.json({ isValid: false }, { status: 401 });
    }
    if (session.authProvider === 'supabase')
      return NextResponse.json({ isValid: true, user: session });

    const userDoc = await adminDb.collection('users').doc(session.uid).get();
    if (!userDoc.exists) {
      await clearSession();
      return NextResponse.json({ isValid: false }, { status: 401 });
    }

    const data = userDoc.data()!;
    const role =
      (
        data.role === 'developer' ||
        data.email?.toLowerCase() ===
          siteConfig.branding.developer.email.toLowerCase()
      ) ?
        'developer'
      : data.role;
    if (
      !['admin', 'staff', 'developer'].includes(role) ||
      data.disabled === true ||
      data.active === false
    ) {
      await clearSession();
      return NextResponse.json(
        { isValid: false, reason: 'access_revoked' },
        { status: 401 },
      );
    }
    const dbToken = data.deviceToken;

    // If there's no token in DB, it's an old login, let it pass or force them to re-login.
    // Forcing re-login is safer if we want strict single-device limit immediately.
    if (
      siteConfig.singleLogin &&
      (!dbToken || dbToken !== session.deviceToken)
    ) {
      await clearSession();
      return NextResponse.json(
        { isValid: false, reason: 'device_mismatch' },
        { status: 401 },
      );
    }

    const updated = {
      ...session,
      role,
      name: data.name || session.name,
      email: data.email || session.email,
      branchId: typeof data.branchId === 'string' ? data.branchId : undefined,
      access:
        data.access ||
        (role === 'admin' || role === 'developer' ? 'admin-all' : 'staff-all'),
    };
    await setSession(updated);
    return NextResponse.json({ isValid: true, user: updated });
  } catch (err) {
    console.error('Verify device error:', err);
    return NextResponse.json({ isValid: false }, { status: 500 });
  }
}
