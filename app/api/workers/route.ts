import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { adminDb } from '@/lib/firebase/admin';
import {
  getSession,
  getBranchSession,
  hasAdminAccess,
  hasPermission,
  setBranchSession,
} from '@/lib/auth/session';
import { providerFor, supabaseRest } from '@/lib/storage/database';
import { fetchLimit } from '@/lib/site-config';

async function loadBranch(id: string) {
  if (providerFor('branches') === 'supabase')
    return (
      (
        await supabaseRest<Array<Record<string, any>>>(
          `branches?select=id,name,workers,is_active&id=eq.${encodeURIComponent(id)}&limit=1`,
        )
      )[0] || null
    );
  const doc = await adminDb.collection('branches').doc(id).get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const branchSession = await getBranchSession(session.uid);

  if (req.nextUrl.searchParams.get('all') === 'true') {
    if (!hasAdminAccess(session) || !hasPermission(session, 'branches'))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const branches: Array<Record<string, any>> =
      providerFor('branches') === 'supabase' ?
        await supabaseRest<Array<Record<string, any>>>(
          `branches?select=id,name,workers,is_active&limit=${fetchLimit('branches')}`,
        )
      : (
          await adminDb
            .collection('branches')
            .orderBy('name')
            .limit(fetchLimit('branches'))
            .get()
        ).docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    const workers = branches.flatMap((branch) =>
      (branch.workers || []).map((worker: any) => ({
        id: worker.id,
        name: worker.name,
        active: worker.active !== false,
        position: worker.position || 'salesperson',
        branchId: branch.id,
        branchName: branch.name || branch.id,
      })),
    );
    return NextResponse.json(workers, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  const branchId =
    hasAdminAccess(session) ?
      req.nextUrl.searchParams.get('branchId')
    : branchSession?.branchId;

  if (
    !branchId ||
    (!hasAdminAccess(session) && branchId !== branchSession?.branchId)
  )
    return NextResponse.json(
      { error: 'Choose a branch first' },
      { status: 403 },
    );

  const branch = await loadBranch(branchId);

  if (!branch || branch.isActive === false || branch.is_active === false)
    return NextResponse.json({ error: 'Branch unavailable' }, { status: 404 });

  return NextResponse.json(
    (branch.workers || []).map((worker: any) => ({
      id: worker.id,
      name: worker.name,
      active: worker.active !== false,
      position: worker.position || 'salesperson',
      phone: worker.phone || '',
      email: worker.email || '',
      address: worker.address || '',
      imageUrl: worker.imageUrl || '',
      salesCount: Number(worker.salesCount || 0),
      monthlySales: worker.monthlySales || {},
      branchId: branch.id || branchId,
    })),
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const session = await getSession();

  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const branchSession = await getBranchSession(session.uid);
  if (!branchSession)
    return NextResponse.json(
      { error: 'Choose a branch first' },
      { status: 403 },
    );

  const { workerId, passKey } = await req.json();
  const branch = await loadBranch(branchSession.branchId);

  if (!branch || branch.isActive === false || branch.is_active === false)
    return NextResponse.json({ error: 'Branch unavailable' }, { status: 404 });

  const worker = (branch.workers || []).find(
    (item: any) => item.id === workerId && item.active !== false,
  );

  if (
    !worker ||
    typeof passKey !== 'string' ||
    !(await bcrypt.compare(passKey, String(worker.passHash || '')))
  )
    return NextResponse.json(
      { error: 'Invalid worker or passkey' },
      { status: 403 },
    );
  
  await setBranchSession(
    { ...branchSession, workerId: worker.id, workerName: worker.name },
    session.uid,
  );

  return NextResponse.json({
    ok: true,
    worker: { id: worker.id, name: worker.name },
  });
}

export async function PUT(req: NextRequest) {
  const session = await getSession();
  if (!hasAdminAccess(session) || !hasPermission(session, 'branches'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const {branchId, workers} = await req.json();
  
  if (
    typeof branchId !== 'string' ||
    !Array.isArray(workers) ||
    workers.length > 100
  )
    return NextResponse.json({ error: 'Invalid worker list' }, { status: 400 });
  const branch = await loadBranch(branchId);
  if (!branch)
    return NextResponse.json({ error: 'Branch not found' }, { status: 404 });
  const current = branch.workers || [];
  const next = [];
  for (const item of workers) {
    if (typeof item.name !== 'string' || !item.name.trim())
      return NextResponse.json(
        { error: 'Worker names are required' },
        { status: 400 },
      );
    const old = current.find((w: any) => w.id === item.id);
    const passHash =
      item.passKey ?
        await bcrypt.hash(String(item.passKey), 10)
      : old?.passHash;
    if (!passHash)
      return NextResponse.json(
        { error: `Passkey required for ${item.name}` },
        { status: 400 },
      );
    next.push({
      id: old?.id || crypto.randomUUID(),
      name: item.name.trim(),
      active: item.active !== false,
      passHash,
      position: item.position || old?.position || 'salesperson',
      phone: String(item.phone || ''),
      email: String(item.email || ''),
      address: String(item.address || ''),
      imageUrl: String(item.imageUrl || ''),
      salesCount: Number(old?.salesCount || 0),
      monthlySales: old?.monthlySales || {},
      createdAt: old?.createdAt || new Date().toISOString(),
      branchId: branchId,
    });
  }
  if (providerFor('branches') === 'supabase')
    await supabaseRest(`branches?id=eq.${encodeURIComponent(branchId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ workers: next }),
    });
  else
    await adminDb
      .collection('branches')
      .doc(branchId)
      .update({ workers: next });
  return NextResponse.json({
    ok: true,
    workers: next.map((worker: any) => {
      const safeWorker = { ...worker };
      delete safeWorker.passHash;
      return safeWorker;
    }),
  });
}
