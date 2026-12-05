import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import admin from 'firebase-admin';
import {
  getSession,
  getBranchSession,
  hasAdminAccess,
  hasPermission,
} from '@/lib/auth/session';
import { triggerAdminPush } from '@/lib/push/triggerPush';
import { providerFor, supabaseRest } from '@/lib/storage/database';
import { siteConfig } from '@/lib/site-config';

async function incrementWorkerSales(
  branchId: string,
  workerId: string,
  month: string,
) {
  const update = (workers: any[]) => {
    let found = false;
    const next = workers.map((worker) => {
      if (worker.id !== workerId) return worker;
      found = true;
      const monthlySales = { ...(worker.monthlySales || {}) };
      monthlySales[month] = Number(monthlySales[month] || 0) + 1;
      return {
        ...worker,
        salesCount: Number(worker.salesCount || 0) + 1,
        monthlySales,
      };
    });
    if (!found)
      throw new Error('Worker profile disappeared before sale count update');
    return next;
  };
  if (providerFor('branches') === 'supabase') {
    const result = await supabaseRest<boolean>('rpc/increment_worker_sales', {
      method: 'POST',
      body: JSON.stringify({
        p_branch_id: branchId,
        p_worker_id: workerId,
        p_month: month,
      }),
    });
    if (!result)
      throw new Error('Worker profile not found for sale counter update');
    return;
  }
  const ref = adminDb.collection('branches').doc(branchId);
  await adminDb.runTransaction(async (tx) => {
    const branch = await tx.get(ref);
    if (!branch.exists || branch.data()?.isActive === false)
      throw new Error('Branch unavailable');
    tx.update(ref, { workers: update(branch.data()?.workers || []) });
  });
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session)
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!hasPermission(session, 'sales'))
      return NextResponse.json(
        { error: 'Sales access denied' },
        { status: 403 },
      );

    const branchSession = await getBranchSession(session.uid);
    const body = await req.json();

    const branchId =
      hasAdminAccess(session) ? body.branchId : branchSession?.branchId;
    if (!branchId)
      return NextResponse.json(
        { error: 'No branch selected' },
        { status: 400 },
      );

    if (
      siteConfig.branding.hasWorkers &&
      !hasAdminAccess(session) &&
      (!branchSession?.workerId || !branchSession.workerName)
    )
      return NextResponse.json(
        { error: 'Select and verify a worker before processing sales' },
        { status: 403 },
      );

    const branchIsActive =
      providerFor('branches') === 'supabase' ?
        (
          await supabaseRest<Array<Record<string, unknown>>>(
            `branches?select=id,is_active&id=eq.${encodeURIComponent(String(branchId))}&limit=1`,
          )
        ).some((branch) => branch.is_active !== false)
      : (() => null)();

    const activeBranch =
      branchIsActive === null ?
        await adminDb.collection('branches').doc(String(branchId)).get()
      : null;

    if (
      branchIsActive === false ||
      (activeBranch &&
        (!activeBranch.exists || activeBranch.data()?.isActive === false))
    )
      return NextResponse.json(
        { error: 'Branch is unavailable' },
        { status: 403 },
      );
    let acceptedWorkerName: string | null = null;
    if (siteConfig.branding.hasWorkers && !hasAdminAccess(session)) {
      if (!branchSession?.workerId)
        return NextResponse.json(
          { error: 'Select a worker before accepting payment' },
          { status: 403 },
        );
      const workerBranch =
        providerFor('branches') === 'supabase' ?
          (
            await supabaseRest<Array<Record<string, any>>>(
              `branches?select=workers,is_active&id=eq.${encodeURIComponent(String(branchId))}&limit=1`,
            )
          )[0]
        : activeBranch?.data();
      const worker = (workerBranch?.workers || []).find(
        (candidate: any) =>
          candidate.id === branchSession.workerId && candidate.active !== false,
      );
      if (!worker)
        return NextResponse.json(
          {
            error:
              'Your worker profile is paused or removed. Select an active worker before accepting payment.',
          },
          { status: 403 },
        );
      acceptedWorkerName = String(worker.name);
    }

    const {
      items: rawItems,
      discount = 0,
      discountType = 'flat',
      branchName,
    } = body;
    if (!rawItems?.length || rawItems.length > 30)
      return NextResponse.json({ error: 'Cart is empty' }, { status: 400 });

    if (
      !Number.isFinite(Number(discount)) ||
      Number(discount) < 0 ||
      (discountType !== 'flat' && discountType !== 'percent')
    )
      return NextResponse.json({ error: 'Invalid discount' }, { status: 400 });

    if (!hasAdminAccess(session) && branchSession?.branchId !== branchId)
      return NextResponse.json(
        { error: 'Branch access denied' },
        { status: 403 },
      );

    const quantities = new Map<string, number>();
    for (const item of rawItems) {
      if (
        typeof item.productId !== 'string' ||
        !Number.isSafeInteger(Number(item.qty)) ||
        Number(item.qty) < 1
      )
        return NextResponse.json(
          { error: 'Invalid cart item' },
          { status: 400 },
        );
      quantities.set(
        item.productId,
        (quantities.get(item.productId) || 0) + Number(item.qty),
      );
    }
    const items = Array.from(quantities, ([productId, qty]) => ({
      productId,
      qty,
    }));

    // Validate stock and compute profit inside a transaction
    const requestId =
      (
        typeof body.requestId === 'string' &&
        /^[a-zA-Z0-9_-]{12,80}$/.test(body.requestId)
      ) ?
        body.requestId
      : crypto.randomUUID();
    const saleRef = adminDb.collection('sales').doc(requestId);
    const pendingPushes: any[] = [];
    let saleCreated = false;

    const prodRefs = items.map((item) =>
      adminDb.collection('products').doc(item.productId),
    );

    const createdAtStr = new Date().toISOString();
    const monthStr = createdAtStr.substring(0, 7); // YYYY-MM

    const statsRefs = [
      adminDb.collection('sales_stats').doc('all_all'),
      adminDb.collection('sales_stats').doc(`branch_${branchId}`),
      adminDb.collection('sales_stats').doc(`month_${monthStr}`),
      adminDb
        .collection('sales_stats')
        .doc(`branch_${branchId}_month_${monthStr}`),
    ];

    if (providerFor('products') === 'supabase') {
      const reserved = await supabaseRest<Array<Record<string, unknown>>>(
        'rpc/reserve_sale_stock',
        {
          method: 'POST',
          body: JSON.stringify({
            p_sale_id: saleRef.id,
            p_branch_id: branchId,
            p_items: items,
          }),
        },
      );
      const saleItems = reserved.map((item) => ({
        productId: String(item.productId),
        name: String(item.name),
        qty: Number(item.qty),
        sellingPrice: Number(item.sellingPrice),
        buyingPrice: Number(item.buyingPrice),
        itemProfit:
          (Number(item.sellingPrice) - Number(item.buyingPrice)) *
          Number(item.qty),
      }));
      if (!saleItems.length)
        return NextResponse.json(
          { error: 'Sale reservation returned no products' },
          { status: 500 },
        );
      const subtotal = saleItems.reduce(
        (sum, item) => sum + item.sellingPrice * item.qty,
        0,
      );
      const discountAmount =
        discountType === 'percent' ?
          Math.min((Number(discount) / 100) * subtotal, subtotal)
        : Math.min(Number(discount), subtotal);
      const total = subtotal - discountAmount;
      const saleProfit =
        saleItems.reduce((sum, item) => sum + item.itemProfit, 0) -
        discountAmount;
      const createdAt = new Date().toISOString();
      const pendingPushes: any[] = [];
      try {
        await adminDb.runTransaction(
          async (tx: FirebaseFirestore.Transaction) => {
            saleCreated = false;
            const existingSale = await tx.get(saleRef);
            if (existingSale.exists) return;
            saleCreated = true;
            const statsDocs = await Promise.all(
              statsRefs.map((statsRef) => tx.get(statsRef)),
            );
            statsRefs.forEach((statsRef, index) =>
              tx.set(
                statsRef,
                {
                  initialized: statsDocs[index].data()?.initialized === true,
                  totalRevenue: admin.firestore.FieldValue.increment(total),
                  totalProfit: admin.firestore.FieldValue.increment(saleProfit),
                  totalDiscount:
                    admin.firestore.FieldValue.increment(discountAmount),
                  count: admin.firestore.FieldValue.increment(1),
                  updatedAt: createdAt,
                },
                { merge: true },
              ),
            );
            tx.set(saleRef, {
              branchId,
              branchName: branchSession?.branchName || branchName || branchId,
              staffId: session.uid,
              staffName: session.name,
              workerId: branchSession?.workerId || null,
              worker: acceptedWorkerName,
              items: saleItems,
              subtotal,
              discount: discountAmount,
              total,
              profit: saleProfit,
              profitMargin:
                total > 0 ? Math.round((saleProfit / total) * 10000) / 100 : 0,
              status: 'completed',
              createdAt,
            });
            const notifRef = adminDb.collection('notifications').doc();
            tx.set(notifRef, {
              type: 'success',
              title: 'Sale Completed',
              message: `Sale processed successfully at ${branchSession?.branchName || branchName || branchId} branch.`,
              branchId,
              read: false,
              createdAt,
            });
            pendingPushes.push({
              title: 'Sale Completed',
              body: `Sale processed successfully at ${branchSession?.branchName || branchName || branchId} branch.`,
              icon: '/favicon.png',
              badge: '/favicon.png',
              tag: 'sale-completed',
              url: '/admin/notifications',
            });
          },
        );
      } catch (error) {
        const persisted = await saleRef.get().catch(() => null);
        if (persisted?.exists)
          await supabaseRest('rpc/finalize_sale_stock', {
            method: 'POST',
            body: JSON.stringify({ p_sale_id: saleRef.id }),
          }).catch(console.error);
        else
          await supabaseRest('rpc/rollback_sale_stock', {
            method: 'POST',
            body: JSON.stringify({ p_sale_id: saleRef.id }),
          }).catch(console.error);
        throw error;
      }
      await supabaseRest('rpc/finalize_sale_stock', {
        method: 'POST',
        body: JSON.stringify({ p_sale_id: saleRef.id }),
      }).catch((err) =>
        console.error(
          '[Sale] Stock reservation finalization will need retry',
          err,
        ),
      );
      if (saleCreated && branchSession?.workerId)
        await incrementWorkerSales(
          String(branchId),
          branchSession.workerId,
          monthStr,
        ).catch((err) =>
          console.error('[Sale] Worker sales counter update failed', err),
        );
      await Promise.allSettled(
        pendingPushes.map((push) => triggerAdminPush(push)),
      );
      return NextResponse.json({ saleId: saleRef.id }, { status: 201 });
    }

    await adminDb.runTransaction(async (tx: FirebaseFirestore.Transaction) => {
      pendingPushes.length = 0; // Clear on retry
      saleCreated = false;

      const existingSale = await tx.get(saleRef);
      if (existingSale.exists) return;
      saleCreated = true;

      // Read products and current aggregates before executing any transaction writes.
      const [prodDocs, statsDocs] = await Promise.all([
        Promise.all(prodRefs.map((ref) => tx.get(ref))),
        Promise.all(statsRefs.map((ref) => tx.get(ref))),
      ]);

      for (let i = 0; i < prodDocs.length; i++) {
        const prodDoc = prodDocs[i];
        const item = items[i];

        if (!prodDoc.exists) {
          throw new Error(`Product ${item.productId} not found`);
        }

        const prod = prodDoc.data()!;
        const branchStock =
          Array.isArray(prod.branchStocks) ?
            prod.branchStocks.find((entry: any) => entry.branchId === branchId)
          : null;
        const available =
          branchStock ? Number(branchStock.stock)
          : prod.branchId === branchId ? Number(prod.stock)
          : NaN;
        if (!Number.isFinite(available) || available < item.qty) {
          throw new Error(`Insufficient stock for "${prod.name}"`);
        }
      }

      let subtotal = 0;
      let grossProfit = 0;
      const saleItems = [];

      for (let i = 0; i < prodDocs.length; i++) {
        const prodDoc = prodDocs[i];
        const item = items[i];
        const prod = prodDoc.data()!;
        const branchStocks =
          Array.isArray(prod.branchStocks) ? [...prod.branchStocks] : null;
        const branchIndex =
          branchStocks?.findIndex(
            (entry: any) => entry.branchId === branchId,
          ) ?? -1;
        const branchStock =
          branchIndex >= 0 ? branchStocks![branchIndex] : null;
        const currentStock =
          branchStock ? Number(branchStock.stock) : Number(prod.stock);
        const currentReorder =
          branchStock ? Number(branchStock.reorder) : Number(prod.reorder);

        const itemRevenue = prod.sellingPrice * item.qty;
        const itemCost = prod.buyingPrice * item.qty;
        const itemProfit = itemRevenue - itemCost;

        subtotal += itemRevenue;
        grossProfit += itemProfit;

        saleItems.push({
          productId: item.productId,
          name: prod.name,
          qty: item.qty,
          sellingPrice: prod.sellingPrice,
          buyingPrice: prod.buyingPrice,
          itemProfit,
        });

        const newStock = currentStock - item.qty;
        if (branchStock && branchStocks) {
          branchStocks[branchIndex] = {
            ...branchStock,
            stock: newStock,
            outOfStock: newStock === 0,
            outOfStockAt:
              newStock === 0 ? branchStock.outOfStockAt || createdAtStr : null,
          };
          tx.update(prodRefs[i], {
            branchStocks,
            branchIds: branchStocks.map((entry: any) => entry.branchId),
            hasOutOfStockStock: branchStocks.some(
              (entry: any) => entry.stock === 0,
            ),
            ...(prod.branchId === branchId ?
              { stock: newStock, reorder: currentReorder }
            : {}),
            outOfStock: branchStocks.every((entry: any) => entry.stock === 0),
            outOfStockAt:
              branchStocks.every((entry: any) => entry.stock === 0) ?
                createdAtStr
              : null,
            updatedAt: createdAtStr,
          });
        } else
          tx.update(prodRefs[i], {
            stock: newStock,
            outOfStock: newStock === 0,
            outOfStockAt:
              newStock === 0 ? prod.outOfStockAt || createdAtStr : null,
            updatedAt: createdAtStr,
          });

        const reorderLimit = currentReorder || 5;
        if (newStock <= reorderLimit) {
          const notifRef = adminDb.collection('notifications').doc();
          const type = newStock === 0 ? 'danger' : 'warning';
          const title = newStock === 0 ? 'Out of Stock' : 'Low Stock Alert';
          const message = `${prod.name} has reached ${newStock} units left at ${branchName || branchId} branch.`;

          tx.set(notifRef, {
            type,
            title,
            message,
            branchId,
            productId: item.productId,
            read: false,
            createdAt: new Date().toISOString(),
          });

          pendingPushes.push({
            title,
            body: message,
            icon: '/favicon.png',
            badge: '/favicon.png',
            tag: type,
            url: '/admin/notifications',
          });
        }
      }

      // Discount calc
      const discountAmount =
        discountType === 'percent' ?
          Math.min((discount / 100) * subtotal, subtotal)
        : Math.min(discount, subtotal);

      const total = subtotal - discountAmount;
      const saleProfit = grossProfit - discountAmount;
      const profitMargin = total > 0 ? (saleProfit / total) * 100 : 0;

      tx.set(saleRef, {
        branchId,
        branchName: branchName || '',
        staffId: session.uid,
        staffName: session.name,
        workerId: branchSession?.workerId || null,
        worker: acceptedWorkerName,
        items: saleItems,
        subtotal,
        discount: discountAmount,
        total,
        profit: saleProfit,
        profitMargin: Math.round(profitMargin * 100) / 100,
        status: 'completed',
        createdAt: createdAtStr,
      });

      // Update initialized stats in real-time
      for (let i = 0; i < statsRefs.length; i++) {
        const sRef = statsRefs[i];
        {
          tx.set(
            sRef,
            {
              // Never claim historical totals are complete when the aggregate was
              // absent/uninitialized before this sale. A separate explicit bootstrap
              // must establish the baseline first.
              initialized: statsDocs[i].data()?.initialized === true,
              totalRevenue: admin.firestore.FieldValue.increment(total),
              totalProfit: admin.firestore.FieldValue.increment(saleProfit),
              totalDiscount:
                admin.firestore.FieldValue.increment(discountAmount),
              count: admin.firestore.FieldValue.increment(1),
              updatedAt: createdAtStr,
            },
            { merge: true },
          );
        }
      }

      const saleNotifRef = adminDb.collection('notifications').doc();
      const saleTitle = 'Sale Completed';
      const saleMessage = `Sale processed successfully at ${branchName || branchId} branch.`;

      tx.set(saleNotifRef, {
        type: 'success',
        title: saleTitle,
        message: saleMessage,
        branchId,
        read: false,
        createdAt: new Date().toISOString(),
      });

      pendingPushes.push({
        title: saleTitle,
        body: saleMessage,
        icon: '/favicon.png',
        badge: '/favicon.png',
        tag: 'sale-completed',
        url: '/admin/notifications',
      });
    });

    if (saleCreated && branchSession?.workerId)
      await incrementWorkerSales(
        String(branchId),
        branchSession.workerId,
        monthStr,
      ).catch((err) =>
        console.error('[Sale] Worker sales counter update failed', err),
      );

    // Trigger all push notifications AFTER the transaction has committed successfully
    await Promise.allSettled(
      pendingPushes.map((push) => triggerAdminPush(push)),
    );

    return NextResponse.json({ saleId: saleRef.id }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Sale failed';
    console.error('Sale error:', err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
