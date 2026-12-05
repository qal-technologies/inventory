import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, hasPermission } from '@/lib/auth/session';
import { siteConfig } from '@/lib/site-config';
import { providerFor, supabaseRest } from '@/lib/storage/database';
import { deleteCloudinaryImage } from '@/lib/cloudinaryAdmin';

const BATCH_LIMIT = 30;
function monthCutoff(months: number) {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date;
}
async function cleanup(mode: 'sales' | 'out-of-stock', months: number) {
  const cutoff = monthCutoff(months).toISOString();
  if (mode === 'sales') {
    const snapshot = await adminDb
      .collection('sales')
      .where('createdAt', '<', cutoff)
      .orderBy('createdAt', 'asc')
      .limit(BATCH_LIMIT)
      .get();
    if (snapshot.empty) return { deleted: 0, hasMore: false };
    const batch = adminDb.batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    return { deleted: snapshot.size, hasMore: snapshot.size === BATCH_LIMIT };
  }
  if (providerFor('products') === 'supabase') {
    const rows = await supabaseRest<Array<Record<string, unknown>>>(
      `products?select=id,image_url,group_id&out_of_stock=eq.true&stock=eq.0&out_of_stock_at=lt.${encodeURIComponent(cutoff)}&limit=${BATCH_LIMIT}`,
    );
    if (!rows.length) return { deleted: 0, hasMore: false };
    const ids = rows.map((row) => String(row.id));
    const deleted = await supabaseRest<Array<Record<string, unknown>>>(
      `products?id=in.(${ids.map(encodeURIComponent).join(',')})&out_of_stock=eq.true&stock=eq.0&out_of_stock_at=lt.${encodeURIComponent(cutoff)}`,
      { method: 'DELETE', headers: { Prefer: 'return=representation' } },
    );
    const remainingGroups = new Set<string>();
    await Promise.all(deleted.map(async (row) => {
      const groupId = String(row.group_id || row.id);
      const siblings = await supabaseRest<Array<unknown>>(`products?select=id&group_id=eq.${encodeURIComponent(groupId)}&limit=1`);
      if (siblings.length) remainingGroups.add(groupId);
    }));
    const imageUrls = new Set(deleted
      .filter((row) => !remainingGroups.has(String(row.group_id || row.id)))
      .map((row) => String(row.image_url || ''))
      .filter((url) => url.includes('cloudinary.com')));
    await Promise.allSettled([...imageUrls].map((url) => deleteCloudinaryImage(url)));
    return { deleted: deleted.length, hasMore: deleted.length === BATCH_LIMIT };
  }
  const snapshot = await adminDb
    .collection('products')
    .where('outOfStock', '==', true)
    .where('stock', '==', 0)
    .where('outOfStockAt', '<=', cutoff)
    .limit(BATCH_LIMIT)
    .get();
  if (snapshot.empty) return { deleted: 0, hasMore: false };
  const candidates = snapshot.docs;
  const deleted = await adminDb.runTransaction(async (transaction: FirebaseFirestore.Transaction) => {
    const current = await Promise.all(candidates.map((doc) => transaction.get(doc.ref)));
    const eligible = current.filter((doc) => {
      const data = doc.data();
      return doc.exists && data?.outOfStock === true && Number(data.stock) === 0 && String(data.outOfStockAt || '') <= cutoff;
    });
    eligible.forEach((doc) => transaction.delete(doc.ref));
    return eligible.map((doc) => {
      const data=doc.data()||{};
      return { id: doc.id, imageUrl:data.imageUrl, groupId:data.groupId };
    });
  });
  const removedIds = new Set(deleted.map((row) => row.id));
  const imageUrls = new Set<string>();
  await Promise.all(deleted.map(async (row) => {
    const image = String(row.imageUrl || '');
    if (!image.includes('cloudinary.com')) return;
    const groupId = String(row.groupId || row.id);
    const siblings = await adminDb.collection('products').where('groupId', '==', groupId).limit(2).get();
    if (!siblings.docs.some((doc) => !removedIds.has(doc.id))) imageUrls.add(image);
  }));
  await Promise.allSettled([...imageUrls].map((url) => deleteCloudinaryImage(url)));
  return { deleted: deleted.length, hasMore: deleted.length === BATCH_LIMIT };
}
async function run(mode: 'sales' | 'out-of-stock', months: number) {
  const enabled =
    mode === 'sales' ?
      siteConfig.monthlyCleanup?.active
    : siteConfig.monthlyCleanup?.outOfStock?.active;
  if (!enabled)
    return NextResponse.json(
      { error: `${mode} cleanup is disabled` },
      { status: 403 },
    );
  return NextResponse.json({ mode, months, ...(await cleanup(mode, months)) });
}
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !hasPermission(session, 'users'))
    return NextResponse.json(
      { error: 'Full admin access required' },
      { status: 403 },
    );
  try {
    const body = await req.json();
    const months = Number(body.months);
    const mode = body.mode;
    if (
      !['sales', 'out-of-stock'].includes(mode) ||
      !(mode === 'sales' ? [2, 3, 4, 5] : [1, 2, 3, 4, 5]).includes(months)
    )
      return NextResponse.json(
        {
          error: 'Choose an allowed cleanup duration and a valid cleanup type',
        },
        { status: 400 },
      );
    return await run(mode, months);
  } catch (err) {
    console.error('[Cleanup] manual cleanup failed', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Cleanup failed' },
      { status: 500 },
    );
  }
}
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const tasks: Array<Promise<{ mode: string; result: unknown }>> = [];
  if (siteConfig.monthlyCleanup?.active)
    tasks.push(
      cleanup(
        'sales',
        Math.max(2, siteConfig.monthlyCleanup.duration || 3),
      ).then((result) => ({ mode: 'sales', result })),
    );
  if (siteConfig.monthlyCleanup?.outOfStock.active)
    tasks.push(
      cleanup(
        'out-of-stock',
        Math.max(1, siteConfig.monthlyCleanup.outOfStock.duration || 1),
      ).then((result) => ({ mode: 'out-of-stock', result })),
    );
  try {
    return NextResponse.json({ ok: true, tasks: await Promise.all(tasks) });
  } catch (err) {
    console.error('[Cleanup] cron failed', err);
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 });
  }
}
