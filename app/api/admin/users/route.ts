import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { getSession, hasPermission } from '@/lib/auth/session';
import {
  providerFor,
  supabaseRest,
  supabaseAdminUpdateUser,
  supabaseAdminDeleteUser,
} from '@/lib/storage/database';
import { siteConfig } from '@/lib/site-config';

const allowedAccess = new Set([
  'admin-all',
  'admin-inventory',
  'admin-stats',
  'admin-sales',
  'staff-all',
  'staff-view',
]);

function canManage(
  user: { email?: string; uid?: string; role?: string },
  session: { email: string; uid: string },
) {
  return (
    user.role !== 'developer' &&
    user.uid !== session.uid &&
    user.email?.toLowerCase() !== session.email.toLowerCase() &&
    user.email?.toLowerCase() !==
      siteConfig.branding.developer.email.toLowerCase()
  );
}

async function guard() {
  const session = await getSession();
  if (!session || !hasPermission(session, 'users'))
    return {
      error: NextResponse.json(
        { error: 'Admin access required' },
        { status: 403 },
      ),
    };
  return { session };
}

export async function GET(req: NextRequest) {
  const auth = await guard();

  if (auth.error) return auth.error;

  try {
    const limit = Math.max(
      1,
      Math.min(30, Number(req.nextUrl.searchParams.get('limit') || 30)),
    );

    const cursor = req.nextUrl.searchParams.get('cursor');

    if (providerFor('access') === 'supabase') {
      const offset = Math.max(0, Number(cursor) || 0);
      const params = new URLSearchParams({
        select: 'user_id,email,name,role,access,branch_id,active,created_at',
        order: 'created_at.desc',
        limit: String(limit),
        offset: String(offset),
      });

      const users = await supabaseRest<Array<Record<string, unknown>>>(
        `user_access?${params}`,
      );

      return NextResponse.json({
        users: users
          .filter((u) =>
            canManage(
              {
                uid: String(u.user_id),
                email: String(u.email),
                role: String(u.role),
              },
              auth.session,
            ),
          )
          .map((u) => ({
            uid: u.user_id,
            email: u.email,
            name: u.name,
            role: u.role,
            access: u.access,
            branchId: u.branch_id,
            active: u.active,
            createdAt: u.created_at,
          })),
        nextCursor:
          users.length === limit ? String(offset + users.length) : null,
      });
    }

    const result = await adminAuth.listUsers(limit, cursor || undefined);

    const docs =
      result.users.length ?
        await adminDb.getAll(
          ...result.users.map((user) =>
            adminDb.collection('users').doc(user.uid),
          ),
        )
      : [];

    const users = result.users
      .map((user, index) => {
        const data = docs[index].data() || {};
        return {
          uid: user.uid,
          email: user.email || data.email || '',
          name: user.displayName || data.name || '',
          role: data.role || 'staff',
          access: data.access || 'staff-all',
          branchId: data.branchId || null,
          active: !user.disabled && data.active !== false,
          createdAt: user.metadata.creationTime,
        };
      })
      .filter((user) => canManage(user, auth.session));
    return NextResponse.json({ users, nextCursor: result.pageToken || null });
  } catch (err) {
    console.error('[Users API] list failed', err);
    return NextResponse.json(
      { error: 'Failed to load accounts' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await guard();
  if (auth.error) return auth.error;
  try {
    const body = await req.json();
    const { uid, email, name, role, access, branchId, active, password } = body;
    if (
      typeof uid !== 'string' ||
      !['admin', 'staff'].includes(role) ||
      !allowedAccess.has(access) ||
      (role === 'staff' && !branchId)
    )
      return NextResponse.json(
        { error: 'Invalid account update' },
        { status: 400 },
      );
    if (
      (role === 'admin' && !String(access).startsWith('admin-')) ||
      (role === 'staff' && !String(access).startsWith('staff-'))
    )
      return NextResponse.json(
        { error: 'Access setting does not match role' },
        { status: 400 },
      );
    if (password && (typeof password !== 'string' || password.length < 8))
      return NextResponse.json(
        { error: 'Password must be at least 8 characters' },
        { status: 400 },
      );
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return NextResponse.json(
        { error: 'Invalid email address' },
        { status: 400 },
      );
    if (role === 'staff') {
      const exists =
        providerFor('branches') === 'supabase' ?
          (
            await supabaseRest<Array<unknown>>(
              `branches?select=id&id=eq.${encodeURIComponent(branchId)}&limit=1`,
            )
          ).length > 0
        : (await adminDb.collection('branches').doc(branchId).get()).exists;
      if (!exists)
        return NextResponse.json(
          { error: 'Assigned branch does not exist' },
          { status: 400 },
        );
    }
    if (providerFor('access') === 'supabase') {
      const rows = await supabaseRest<Array<Record<string, unknown>>>(
        `user_access?select=user_id,email,name,role,branch_id&user_id=eq.${encodeURIComponent(uid)}&limit=1`,
      );
      const old = rows[0];
      if (!old)
        return NextResponse.json(
          { error: 'Account not found' },
          { status: 404 },
        );
      if (
        !canManage(
          { uid, email: String(old.email), role: String(old.role) },
          auth.session,
        )
      )
        return NextResponse.json(
          { error: 'This account is protected' },
          { status: 403 },
        );
      const app_metadata = { role, branch_id: branchId || null };
      await supabaseAdminUpdateUser(uid, {
        ...(email ? { email } : {}),
        ...(email ? { email_confirm: true } : {}),
        ...(password ? { password } : {}),
        user_metadata: { name: name || old.name },
        app_metadata,
      });
      await supabaseRest(`user_access?user_id=eq.${encodeURIComponent(uid)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          email: email || old.email,
          name: name || old.name,
          role,
          access,
          branch_id: branchId || null,
          active: active !== false,
          updated_at: new Date().toISOString(),
        }),
      });
    } else {
      const ref = adminDb.collection('users').doc(uid);
      const doc = await ref.get();
      if (!doc.exists)
        return NextResponse.json(
          { error: 'Account not found' },
          { status: 404 },
        );
      const old = doc.data()!;
      if (!canManage({ uid, email: String(old.email) }, auth.session))
        return NextResponse.json(
          { error: 'This account is protected' },
          { status: 403 },
        );
      await adminAuth.updateUser(uid, {
        ...(email ? { email } : {}),
        ...(password ? { password } : {}),
        ...(name ? { displayName: name } : {}),
        disabled: active === false,
      });
      await ref.update({
        email: email || old.email,
        name: name || old.name,
        role,
        access,
        branchId: branchId || null,
        active: active !== false,
        updatedAt: new Date().toISOString(),
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[Users API] update failed', err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Failed to update account',
      },
      { status: 500 },
    );
  }
}
export async function DELETE(req: NextRequest) {
  const auth = await guard();
  if (auth.error) return auth.error;
  try {
    const uid = req.nextUrl.searchParams.get('uid');
    if (!uid)
      return NextResponse.json(
        { error: 'Account id required' },
        { status: 400 },
      );
    if (uid === auth.session.uid)
      return NextResponse.json(
        { error: 'You cannot delete your own account' },
        { status: 403 },
      );
    if (providerFor('access') === 'supabase') {
      const rows = await supabaseRest<Array<Record<string, unknown>>>(
        `user_access?select=email,role&user_id=eq.${encodeURIComponent(uid)}&limit=1`,
      );
      if (!rows[0])
        return NextResponse.json(
          { error: 'Account not found' },
          { status: 404 },
        );
      if (String(rows[0].role) === 'developer')
        return NextResponse.json(
          { error: 'Developer account is protected' },
          { status: 403 },
        );
      if (
        String(rows[0].email).toLowerCase() ===
        siteConfig.branding.developer.email.toLowerCase()
      )
        return NextResponse.json(
          { error: 'Developer account is protected' },
          { status: 403 },
        );
      await supabaseAdminDeleteUser(uid);
    } else {
      const doc = await adminDb.collection('users').doc(uid).get();
      if (!doc.exists)
        return NextResponse.json(
          { error: 'Account not found' },
          { status: 404 },
        );
      if (
        String(doc.data()?.role) === 'developer' ||
        String(doc.data()?.email).toLowerCase() ===
          siteConfig.branding.developer.email.toLowerCase()
      )
        return NextResponse.json(
          { error: 'Developer account is protected' },
          { status: 403 },
        );
      await adminAuth.deleteUser(uid);
      await doc.ref.delete();
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[Users API] delete failed', err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Failed to delete account',
      },
      { status: 500 },
    );
  }
}
