import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import {
  setSession,
  clearBranchSession,
  type SessionPayload,
} from '@/lib/auth/session';
import { siteConfig } from '@/lib/site-config';
import {
  providerFor,
  supabasePasswordLogin,
  supabaseRest,
} from '@/lib/storage/database';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (providerFor('access') === 'supabase') {
      const { email, password } = body;
      if (!email || !password)
        return NextResponse.json(
          { error: 'Email and password are required' },
          { status: 400 },
        );
      const auth = await supabasePasswordLogin(String(email), String(password));
      const records = await supabaseRest<Array<Record<string, unknown>>>(
        `user_access?select=user_id,email,name,role,access,branch_id,active&user_id=eq.${encodeURIComponent(auth.user.id)}&limit=1`,
      );
      const data = records[0];
      if (!data || data.active === false)
        return NextResponse.json(
          { error: 'Account is not registered or is disabled' },
          { status: 403 },
        );
      const role =
        (
          auth.user.email?.toLowerCase() ===
          siteConfig.branding.developer.email.toLowerCase()
        ) ?
          'developer'
        : data.role;
      if (!['admin', 'staff', 'developer'].includes(String(role)))
        return NextResponse.json(
          { error: 'Account role is invalid' },
          { status: 403 },
        );
      await clearBranchSession();
      await setSession({
        uid: auth.user.id,
        role: role as 'admin' | 'staff' | 'developer',
        name: String(data.name || ''),
        email: String(data.email || auth.user.email || email),
        access: String(
          data.access ||
            (role === 'admin' || role === 'developer' ?
              'admin-all'
            : 'staff-all'),
        ) as SessionPayload['access'],
        branchId: data.branch_id ? String(data.branch_id) : undefined,
        authProvider: 'supabase',
        accessToken: auth.access_token,
      });
      return NextResponse.json({
        uid: auth.user.id,
        role,
        name: data.name,
        email: data.email,
        access: data.access,
        branchId: data.branch_id,
      });
    }
    const { idToken } = body;
    if (!idToken)
      return NextResponse.json({ error: 'Missing token' }, { status: 400 });

    const decoded = await adminAuth.verifyIdToken(idToken);
    const userDoc = await adminDb.collection('users').doc(decoded.uid).get();

    if (!userDoc.exists) {
      return NextResponse.json(
        { error: 'User not registered in authenticator' },
        { status: 403 },
      );
    }

    const data = userDoc.data()!;
    if (data.disabled === true || data.active === false)
      return NextResponse.json(
        { error: 'Account is disabled' },
        { status: 403 },
      );
    let deviceToken = undefined;

    if (siteConfig.singleLogin) {
      deviceToken = crypto.randomUUID();

      await adminDb.collection('users').doc(decoded.uid).update({
        deviceToken,
      });
    }

    const role =
      (
        data.role === 'developer' ||
        data.email?.toLowerCase() ===
          siteConfig.branding.developer.email.toLowerCase()
      ) ?
        'developer'
      : data.role;
    if (role !== 'admin' && role !== 'staff' && role !== 'developer') {
      return NextResponse.json(
        { error: 'Account role is invalid' },
        { status: 403 },
      );
    }

    await clearBranchSession();

    await setSession({
      uid: decoded.uid,
      role,
      name: data.name,
      email: data.email,
      branchId: data.branchId,
      access:
        data.access ||
        (role === 'admin' || role === 'developer' ? 'admin-all' : 'staff-all'),
      deviceToken,
    });

    return NextResponse.json({
      uid: decoded.uid,
      role,
      name: data.name,
      email: data.email,
      access:
        data.access ||
        (role === 'admin' || role === 'developer' ? 'admin-all' : 'staff-all'),
      branchId: data.branchId,
    });
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json(
      { error: 'Authentication failed' },
      { status: 401 },
    );
  }
}
