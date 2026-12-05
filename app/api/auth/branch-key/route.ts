import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, setBranchSession } from '@/lib/auth/session';
import { hasAdminAccess } from '@/lib/auth/session';
import { providerFor, supabaseRest } from '@/lib/storage/database';

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session)
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { branchId, key } = await req.json();
    if (!branchId)
      return NextResponse.json({ error: 'Missing fields' }, { status: 400 });

    if (!hasAdminAccess(session) && session.branchId && session.branchId !== branchId) {
      const assignedExists = providerFor('branches') === 'supabase'
        ? (await supabaseRest<Array<unknown>>(`branches?select=id&id=eq.${encodeURIComponent(session.branchId)}&limit=1`)).length > 0
        : (await adminDb.collection('branches').doc(session.branchId).get()).exists;
      if (assignedExists) return NextResponse.json({ error:'Branch access denied' }, { status:403 });
    }

    if (hasAdminAccess(session)) {
      let branchEnabled = false;
      if (providerFor('branches') === 'supabase') {
        const row = (await supabaseRest<Array<Record<string,unknown>>>(`branches?select=id,is_active&id=eq.${encodeURIComponent(branchId)}&limit=1`))[0];
        branchEnabled = !!row && row.is_active !== false;
      } else {
        const doc = await adminDb.collection('branches').doc(branchId).get();
        branchEnabled = doc.exists && doc.data()?.isActive !== false;
      }
      if (!branchEnabled) return NextResponse.json({error:'Branch is disabled or unavailable'},{status:403});
    }

    // A certified account-to-branch assignment replaces the shared branch key.
    // This path requires a fresh authenticated session and an exact assignment.
    if (!key && session.role === 'staff' && session.branchId === branchId) {
      if (providerFor('branches') === 'supabase') {
        const rows = await supabaseRest<Array<Record<string,unknown>>>(`branches?select=id,name,is_active&id=eq.${encodeURIComponent(branchId)}&limit=1`);
        if (!rows[0] || rows[0].is_active === false) return NextResponse.json({error:'Assigned branch is disabled or unavailable'},{status:404});
        await setBranchSession({branchId,branchName:String(rows[0].name)},session.uid);
        return NextResponse.json({branchName:rows[0].name,authenticatedAssignment:true});
      }
      const assigned = await adminDb.collection('branches').doc(branchId).get();
      if (!assigned.exists || assigned.data()?.isActive === false) return NextResponse.json({error:'Assigned branch is disabled or unavailable'},{status:404});
      const branchName = String(assigned.data()?.name || branchId);
      await setBranchSession({branchId,branchName},session.uid);
      return NextResponse.json({branchName,authenticatedAssignment:true});
    }
    if (!key) return NextResponse.json({error:'Branch key required'},{status:400});

    if (providerFor('branches') === 'supabase') {
      const rows = await supabaseRest<Array<Record<string,unknown>>>(`branches?select=id,name,key_hash,is_active&id=eq.${encodeURIComponent(branchId)}&limit=1`);
      const branch = rows[0];
      if (!branch || branch.is_active === false) return NextResponse.json({ error:'Branch is disabled or unavailable' }, { status:404 });
      if (!branch.key_hash || !(await bcrypt.compare(key, String(branch.key_hash)))) return NextResponse.json({ error:'Invalid branch key' }, { status:403 });
      await setBranchSession({ branchId, branchName:String(branch.name) },session.uid);
      return NextResponse.json({ branchName:branch.name });
    }

    const branchDoc = await adminDb.collection('branches').doc(branchId).get();
    if (!branchDoc.exists)
      return NextResponse.json({ error: 'Branch not found' }, { status: 404 });

    const branch = branchDoc.data()!;
    if (branch.isActive === false) return NextResponse.json({ error:'Branch is disabled' }, { status:403 });
    const valid = await bcrypt.compare(key, branch.keyHash);

    if (!valid)
      return NextResponse.json(
        { error: 'Invalid branch key' },
        { status: 403 },
      );

    await setBranchSession({ branchId, branchName: branch.name },session.uid);
    return NextResponse.json({ branchName: branch.name });
  } catch (err) {
    console.error('Branch key error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
