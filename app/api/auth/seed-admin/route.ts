import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { getSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { siteConfig } from '@/lib/site-config';
import {
  providerFor,
  supabaseAdminCreateUser,
  supabaseRest,
} from '@/lib/storage/database';

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!hasAdminAccess(session) || !hasPermission(session, 'users'))
      return NextResponse.json(
        { error: 'Admin access required' },
        { status: 403 },
      );
    if (!siteConfig.canCreate)
      return NextResponse.json(
        { error: 'Account creation is disabled' },
        { status: 403 },
      );
    const {
      email,
      password,
      name,
      admin,
      access,
      branchId,
      forWorker,
      passKey,
    } = await req.json();
    const role = admin === true ? 'admin' : 'staff';
    const validAccess = new Set([
      ...(role === 'admin' ?
        ['admin-all', 'admin-inventory', 'admin-stats', 'admin-sales']
      : ['staff-all', 'staff-view']),
    ]);

    if (!admin && (typeof branchId !== 'string' || !branchId.trim()))
      return NextResponse.json(
        { error: 'Staff accounts must be assigned a branch' },
        { status: 400 },
      );

    if (forWorker === true) {
      if (!name || !passKey || !branchId) {
        return NextResponse.json(
          { error: 'Missing required fields' },
          { status: 400 },
        );
      }

      if (typeof name !== 'string' || !name.trim() || name.length > 100)
        return NextResponse.json(
          { error: 'A valid name is required' },
          { status: 400 },
        );

      if (typeof passKey !== 'string' || passKey.length < 8)
        return NextResponse.json(
          { error: 'Passkey must be at least 8 characters' },
          { status: 400 },
        );

      const id = crypto.randomUUID();
      const worker = {
        id,
        name: String(name).trim(),
        passHash: await bcrypt.hash(String(passKey), 10),
        active: true,
        createdAt: new Date().toISOString(),
      };

      if (providerFor('branches') === 'supabase') {
        const branch = (
          await supabaseRest<Array<Record<string, any>>>(
            `branches?select=id,workers,is_active&id=eq.${encodeURIComponent(String(branchId))}&limit=1`,
          )
        )[0];

        if (!branch || branch.is_active === false)
          return NextResponse.json(
            { error: 'Branch unavailable' },
            { status: 400 },
          );

        await supabaseRest(
          `branches?id=eq.${encodeURIComponent(String(branchId))}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              workers: [...(branch.workers || []), worker],
            }),
          },
        );
      } else {
        const ref = adminDb.collection('branches').doc(String(branchId));

        await adminDb.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists || snap.data()?.isActive === false)
            throw new Error('Branch unavailable');
          tx.update(ref, {
            workers: [...(snap.data()?.workers || []), worker],
          });
        });
      }
      return NextResponse.json(
        { worker: { id, name: worker.name, branchId } },
        { status: 201 },
      );

    } else {
      if (!email || !password || !name) {
        return NextResponse.json(
          { error: 'Missing required fields' },
          { status: 400 },
        );
      }

      if (
        typeof email !== 'string' ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      )
        return NextResponse.json(
          { error: 'A valid email is required' },
          { status: 400 },
        );

      if (typeof password !== 'string' || password.length < 8)
        return NextResponse.json(
          { error: 'Password must be at least 8 characters' },
          { status: 400 },
        );

      if (typeof name !== 'string' || !name.trim() || name.length > 100)
        return NextResponse.json(
          { error: 'A valid name is required' },
          { status: 400 },
        );

      if (!validAccess.has(access))
        return NextResponse.json(
          { error: 'Access setting does not match role' },
          { status: 400 },
        );

      if (providerFor('access') === 'supabase') {
        const normalizedEmail = String(email).trim().toLowerCase();
        if (!admin) {
          const branches = await supabaseRest<Array<unknown>>(
            `branches?select=id&id=eq.${encodeURIComponent(branchId)}&limit=1`,
          );
          if (!branches.length)
            return NextResponse.json(
              { error: 'Assigned branch does not exist' },
              { status: 400 },
            );
        }

        const user = await supabaseAdminCreateUser(
          normalizedEmail,
          String(password),
          String(name).trim(),
          role,
          branchId,
        );

        await supabaseRest('user_access', {
          method: 'POST',
          body: JSON.stringify([
            {
              user_id: user.id,
              email: normalizedEmail,
              name: String(name).trim(),
              role,
              access,
              branch_id: branchId || null,
              active: true,
            },
          ]),
        });
        return NextResponse.json({ uid: user.id, role }, { status: 201 });
      }

      if (
        !admin &&
        !(await adminDb.collection('branches').doc(branchId).get()).exists
      )
        return NextResponse.json(
          { error: 'Assigned branch does not exist' },
          { status: 400 },
        );

      // Create Firebase Auth user
      const userRecord = await adminAuth.createUser({
        email,
        password,
        displayName: name,
      });

      // Write Firestore user doc with role
      await adminDb
        .collection('users')
        .doc(userRecord.uid)
        .set({
          uid: userRecord.uid,
          email,
          name,
          role: admin ? 'admin' : 'staff',
          access,
          branchId: branchId || null,
          createdAt: new Date().toISOString(),
        });

      return NextResponse.json(
        { uid: userRecord.uid, role: admin ? 'admin' : 'staff' },
        { status: 201 },
      );
    }
  } catch (err: any) {
    console.error('Seed admin error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to seed admin' },
      { status: 500 },
    );
  }
}
