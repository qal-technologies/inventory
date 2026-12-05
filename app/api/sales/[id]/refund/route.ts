import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import admin from 'firebase-admin';
import { getSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { providerFor, supabaseRest } from '@/lib/storage/database';
import { siteConfig } from '@/lib/site-config';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!siteConfig.branding.canRefund)
    return NextResponse.json(
      { error: 'Sales refunding is not enabled in this business' },
      { status: 403 },
    );

  const session = await getSession();
  if (!hasAdminAccess(session) || !hasPermission(session, 'sales'))
    return NextResponse.json(
      { error: 'Sales admin access required' },
      { status: 403 },
    );
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const reason = String(body.reason || '').trim();

  if (!reason || reason.length > 500)
    return NextResponse.json(
      { error: 'Enter a refund reason (max 500 characters)' },
      { status: 400 },
    );

  const ref = adminDb.collection('sales').doc(id);

  try {
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('Sale not found');
      const sale = snap.data()!;
      if (sale.status === 'refunded' && sale.inventoryRestored !== false)
        throw new Error('Sale is already refunded');
      if (sale.status !== 'completed' && sale.status !== 'refunded')
        throw new Error('Only completed sales can be refunded');
      if (sale.status === 'refunded') return;
      const month = String(sale.createdAt || '').slice(0, 7);
      const statsRefs = [
        adminDb.collection('sales_stats').doc('all_all'),
        adminDb.collection('sales_stats').doc(`branch_${sale.branchId}`),
        adminDb.collection('sales_stats').doc(`month_${month}`),
        adminDb
          .collection('sales_stats')
          .doc(`branch_${sale.branchId}_month_${month}`),
      ];

      const stats = await Promise.all(statsRefs.map((r) => tx.get(r)));

      tx.update(ref, {
        status: 'refunded',
        refundReason: reason,
        refundedAt: new Date().toISOString(),
        refundedBy: session!.uid,
        refundedByName: session!.name,
        inventoryRestored: false,
      });

      stats.forEach((doc, index) => {
        if (doc.exists && doc.data()?.initialized === true)
          tx.set(
            statsRefs[index],
            {
              totalRevenue: admin.firestore.FieldValue.increment(
                -Number(sale.total || 0),
              ),
              totalProfit: admin.firestore.FieldValue.increment(
                -Number(sale.profit || 0),
              ),
              totalDiscount: admin.firestore.FieldValue.increment(
                -Number(sale.discount || 0),
              ),
              count: admin.firestore.FieldValue.increment(-1),
              updatedAt: new Date().toISOString(),
            },
            { merge: true },
          );
      });
    });
    const sale = (await ref.get()).data()!;
    for (const item of sale.items || []) {
      if (providerFor('products') === 'supabase') {
        const row = (
          await supabaseRest<Array<Record<string, any>>>(
            `products?select=id,branch_id,stock,branch_stocks&id=eq.${encodeURIComponent(String(item.productId))}&limit=1`,
          )
        )[0];
        if (!row) continue;
        if (Array.isArray(row.branch_stocks)) {
          const stocks = row.branch_stocks.map((entry: Record<string, any>) =>
            entry.branchId === sale.branchId ?
              {
                ...entry,
                stock: Number(entry.stock) + Number(item.qty),
                outOfStock: false,
                outOfStockAt: null,
              }
            : entry,
          );
          await supabaseRest(
            `products?id=eq.${encodeURIComponent(String(item.productId))}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                branch_stocks: stocks,
                has_out_of_stock_stock: stocks.some(
                  (x: Record<string, any>) => Number(x.stock) === 0,
                ),
                out_of_stock: stocks.every(
                  (x: Record<string, any>) => Number(x.stock) === 0,
                ),
                updated_at: new Date().toISOString(),
              }),
            },
          );
        } else if (row.branch_id === sale.branchId)
          await supabaseRest(
            `products?id=eq.${encodeURIComponent(String(item.productId))}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                stock: Number(row.stock) + Number(item.qty),
                out_of_stock: false,
                out_of_stock_at: null,
              }),
            },
          );
      } else {
        const productRef = adminDb
          .collection('products')
          .doc(String(item.productId));
        await adminDb.runTransaction(async (tx) => {
          const doc = await tx.get(productRef);
          if (!doc.exists) return;
          const product = doc.data()!;
          if (Array.isArray(product.branchStocks)) {
            const stocks = product.branchStocks.map((entry: any) =>
              entry.branchId === sale.branchId ?
                {
                  ...entry,
                  stock: Number(entry.stock) + Number(item.qty),
                  outOfStock: false,
                  outOfStockAt: null,
                }
              : entry,
            );
            tx.update(productRef, {
              branchStocks: stocks,
              hasOutOfStockStock: stocks.some((x: any) => x.stock === 0),
              outOfStock: stocks.every((x: any) => x.stock === 0),
              updatedAt: new Date().toISOString(),
            });
          } else if (product.branchId === sale.branchId)
            tx.update(productRef, {
              stock: admin.firestore.FieldValue.increment(Number(item.qty)),
              outOfStock: false,
              outOfStockAt: null,
            });
        });
      }
    }
    await ref.update({ inventoryRestored: true });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Refund failed' },
      { status: 400 },
    );
  }
}
