import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, getBranchSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { fetchLimit } from '@/lib/site-config';
import { providerFor, supabaseRest } from '@/lib/storage/database';

// GET all branches (public names only, no key hashes)
export async function GET() {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const activeBranch = await getBranchSession(session.uid);
    if (providerFor('branches') === 'supabase') {
      const assignedId = activeBranch?.branchId || session.branchId;
      const params = new URLSearchParams({ select:'id,name,address,payment_account,payment_bank,payment_account_name,created_at,is_active', order:'name.asc', limit:String(fetchLimit('branches')) });
      if (!hasAdminAccess(session)) params.set('id', `eq.${assignedId}`);
      if (!hasAdminAccess(session) && !assignedId) params.delete('id');
      const rows = await supabaseRest<Array<Record<string,unknown>>>(`branches?${params.toString()}`);
      const includePaymentInfo = hasPermission(session,'branches') || !!activeBranch;
      return NextResponse.json(rows.filter(row=>hasAdminAccess(session)||row.is_active!==false).map(row => ({ id:row.id, name:row.name, isActive:row.is_active!==false, ...(includePaymentInfo ? { address:row.address || '', paymentAccount:row.payment_account || '', paymentBank:row.payment_bank || '', paymentAccountName:row.payment_account_name || '' } : {}), createdAt:row.created_at })), { headers:{'Cache-Control':'private, no-store'} });
    }
    if (!hasAdminAccess(session)) {
      const assignedId = activeBranch?.branchId || session.branchId;
      if (!activeBranch) {
        if (assignedId) {
          const assigned = await adminDb.collection('branches').doc(assignedId).get();
          return NextResponse.json(assigned.exists ? [{id:assigned.id,name:assigned.data()?.name}] : [],{headers:{'Cache-Control':'private, no-store'}});
        }
        const names = await adminDb.collection('branches').orderBy('name').limit(fetchLimit('branches')).get();
        return NextResponse.json(names.docs.map((d:any)=>({id:d.id,name:d.data().name})),{headers:{'Cache-Control':'private, no-store'}});
      }
      const doc = await adminDb.collection('branches').doc(activeBranch.branchId).get();
      if (!doc.exists) return NextResponse.json([], { headers: { 'Cache-Control': 'private, no-store' } });
      const data = doc.data()!;
      if (data.isActive === false) return NextResponse.json([], { headers: { 'Cache-Control': 'private, no-store' } });
      return NextResponse.json([{ id: doc.id, name: data.name, address: data.address || '', paymentAccount: data.paymentAccount || '', paymentBank: data.paymentBank || '', paymentAccountName: data.paymentAccountName || '' }], { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const snap = await adminDb.collection('branches').orderBy('name').limit(fetchLimit('branches')).get();
    const branches = snap.docs
      .map((d: any) => {
        const data = d.data();
        return {
          id: d.id,
          name: data.name,
          address: data.address || '',
          paymentAccount: data.paymentAccount || '',
          paymentBank: data.paymentBank || '',
          paymentAccountName: data.paymentAccountName || '',
          isActive: data.isActive !== false,
        };
      })
      .filter((b: any) => b.name);
    const visibleBranches = hasAdminAccess(session) ? branches : branches.filter((b:any)=>b.isActive!==false);
    const safeBranches = hasPermission(session,'branches') ? visibleBranches : visibleBranches.map(({id,name,createdAt}: any) => ({id,name,createdAt}));
    return NextResponse.json(safeBranches, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Failed to fetch branches' }, { status: 500 });
  }
}

// POST — admin creates a new branch
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!hasAdminAccess(session) || !hasPermission(session,'branches'))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { name, address, paymentAccount, paymentBank, paymentAccountName, key } = await req.json();
    if (!name || !key) return NextResponse.json({ error: 'Name and key required' }, { status: 400 });

    const keyHash = await bcrypt.hash(key, 10);
    if (providerFor('branches') === 'supabase') {
      const id = crypto.randomUUID();
      await supabaseRest('branches', { method:'POST', headers:{ Prefer:'return=representation' }, body:JSON.stringify([{ id, name:String(name).trim().toLowerCase(), address:address || '', payment_account:paymentAccount || '', payment_bank:paymentBank || '', payment_account_name:paymentAccountName || '', key_hash:keyHash }]) });
      return NextResponse.json({ id }, { status:201 });
    }
    const docRef = await adminDb.collection('branches').add({
      name: name?.toLowerCase(),
      address: address || '',
      paymentAccount: paymentAccount || '',
      paymentBank: paymentBank || '',
      paymentAccountName: paymentAccountName || '',
      keyHash,
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({ id: docRef.id }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Failed to create branch' }, { status: 500 });
  }
}
