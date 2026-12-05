import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { adminDb } from '@/lib/firebase/admin';
import {
  getSession,
  getBranchSession,
  hasAdminAccess,
  hasPermission,
} from '@/lib/auth/session';
import { deleteCloudinaryImage } from '@/lib/cloudinaryAdmin';
import { triggerAdminPush } from '@/lib/push/triggerPush';
import { providerFor, supabaseRest } from '@/lib/storage/database';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getSession();
    if (!session)
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const branchSession = await getBranchSession(session.uid);
    if (
      !hasAdminAccess(session) &&
      id !== (branchSession?.branchId || session.branchId)
    )
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (providerFor('branches') === 'supabase') {
      const rows = await supabaseRest<Array<Record<string, unknown>>>(
        `branches?select=id,name,address,payment_account,payment_bank,payment_account_name,created_at,is_active&id=eq.${encodeURIComponent(id)}&limit=1`,
      );
      const row = rows[0];
      if (!row)
        return NextResponse.json(
          { error: 'Branch not found' },
          { status: 404 },
        );
      const details = hasPermission(session, 'branches') || !!branchSession;
      return NextResponse.json({
        id: row.id,
        name: row.name,
        ...(details ?
          {
            address: row.address || '',
            paymentAccount: row.payment_account || '',
            paymentBank: row.payment_bank || '',
            paymentAccountName: row.payment_account_name || '',
            workers: row.workers || [],
          }
        : {}),
        createdAt: row.created_at,
        isActive: row.is_active !== false,
      });
    }
    const doc = await adminDb.collection('branches').doc(id).get();
    if (!doc.exists)
      return NextResponse.json({ error: 'Branch not found' }, { status: 404 });
    const data = doc.data();
    const details = hasPermission(session, 'branches') || !!branchSession;
    return NextResponse.json({
      id: doc.id,
      name: data?.name,

      ...(details ?
        {
          address: data?.address || '',
          paymentAccount: data?.paymentAccount || '',
          paymentBank: data?.paymentBank || '',
          paymentAccountName: data?.paymentAccountName || '',
          workers: data?.workers || [],
        }
      : {}),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: 'Failed to fetch branch' },
      { status: 500 },
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getSession();
    if (!hasAdminAccess(session) || !hasPermission(session, 'branches'))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { id } = await params;
    const body = await req.json();
    const {
      name,
      address,
      paymentAccount,
      paymentBank,
      paymentAccountName,
      key,
      isActive,
      workers,
    } = body;

    // Read the exact branch from its configured source.
    const dualDatabase = providerFor('branches') === 'supabase';
    const supabaseCurrent =
      dualDatabase ?
        (
          await supabaseRest<Array<Record<string, unknown>>>(
            `branches?select=id,name&id=eq.${encodeURIComponent(id)}&limit=1`,
          )
        )[0]
      : null;
    const branchDoc =
      dualDatabase ? null : await adminDb.collection('branches').doc(id).get();
    const oldName: string = String(
      supabaseCurrent?.name ||
        (branchDoc?.exists ? branchDoc.data()?.name : '') ||
        '',
    );
    if (!oldName)
      return NextResponse.json({ error: 'Branch not found' }, { status: 404 });

    const updates: Record<string, any> = {};
    if (name !== undefined) updates.name = name;
    if (address !== undefined) updates.address = address;
    if (paymentAccount !== undefined) updates.paymentAccount = paymentAccount;
    if (paymentBank !== undefined) updates.paymentBank = paymentBank;
    if (paymentAccountName !== undefined)
      updates.paymentAccountName = paymentAccountName;
    if (isActive !== undefined) updates.isActive = isActive === true;
    if (workers !== undefined && workers.length) updates.workers = workers;

    if (key) {
      updates.keyHash = await bcrypt.hash(key, 10);
    }

    if (providerFor('branches') === 'supabase') {
      const supabaseUpdates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (name !== undefined) supabaseUpdates.name = String(name).trim();
      if (address !== undefined) supabaseUpdates.address = address;
      if (paymentAccount !== undefined)
        supabaseUpdates.payment_account = paymentAccount;
      if (paymentBank !== undefined) supabaseUpdates.payment_bank = paymentBank;
      if (paymentAccountName !== undefined)
        supabaseUpdates.payment_account_name = paymentAccountName;
      if(isActive !== undefined) supabaseUpdates.is_active = isActive === true;
      if (workers !== undefined && workers.length) updates.workers = workers;

      if (updates.keyHash) supabaseUpdates.key_hash = updates.keyHash;
      const changed = await supabaseRest<Array<Record<string, unknown>>>(
        `branches?id=eq.${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(supabaseUpdates),
        },
      );
      if (!changed.length)
        return NextResponse.json(
          { error: 'Branch not found' },
          { status: 404 },
        );
      return NextResponse.json({ ok: true, oldName, newName: name || oldName });
    }

    // Update the branch document itself (ID never changes)
    await adminDb.collection('branches').doc(id).update(updates);

    // If the branch name changed, propagate the new name to all existing sales
    const newName: string = name !== undefined ? name : oldName;
    if (name !== undefined && name !== oldName) {
      // Fetch all sales for this branch
      const salesSnap = await adminDb
        .collection('sales')
        .where('branchId', '==', id)
        .get();

      if (!salesSnap.empty) {
        const BATCH_SIZE = 499;
        const saleDocs = salesSnap.docs;
        for (let i = 0; i < Math.ceil(saleDocs.length / BATCH_SIZE); i++) {
          const batch = adminDb.batch();
          const chunk = saleDocs.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
          chunk.forEach((doc) =>
            batch.update(doc.ref, { branchName: newName }),
          );
          await batch.commit();
        }
      }

      // Create a notification for the rename
      const title = 'Branch Renamed';
      const message = `Branch "${oldName}" has been renamed to "${newName}". All sales records updated.`;

      await adminDb.collection('notifications').add({
        type: 'info',
        title,
        message,
        branchId: id,
        read: false,
        createdAt: new Date().toISOString(),
      });

      await triggerAdminPush({
        title,
        body: message,
        icon: '/favicon.png',
        badge: '/favicon.png',
        tag: 'info',
        url: '/admin/notifications',
      });
    }

    return NextResponse.json({ ok: true, oldName, newName });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: 'Failed to update branch' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getSession();
    if (!hasAdminAccess(session) || !hasPermission(session, 'branches'))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { id } = await params;
    if (providerFor('branches') === 'supabase') {
      let linked: Array<Record<string, any>>;
      do {
        linked = await supabaseRest<Array<Record<string, any>>>(
          `products?select=id,image_url,branch_id,branch_ids,branch_stocks,stock,reorder,out_of_stock,out_of_stock_at&or=${encodeURIComponent(`(branch_id.eq.${id},branch_ids.cs.{${id}})`)}&limit=200`,
        );
        for (const product of linked) {
          if (Array.isArray(product.branch_stocks)) {
            const remaining = product.branch_stocks.filter(
              (entry: Record<string, unknown>) => entry.branchId !== id,
            );
            if (!remaining.length) {
              await supabaseRest(
                `products?id=eq.${encodeURIComponent(String(product.id))}`,
                { method: 'DELETE' },
              );
              continue;
            }
            const primary =
              remaining.find(
                (entry: Record<string, unknown>) =>
                  entry.branchId === product.branch_id,
              ) || remaining[0];
            await supabaseRest(
              `products?id=eq.${encodeURIComponent(String(product.id))}`,
              {
                method: 'PATCH',
                body: JSON.stringify({
                  branch_stocks: remaining,
                  branch_ids: remaining.map(
                    (entry: Record<string, unknown>) => entry.branchId,
                  ),
                  branch_id: primary.branchId,
                  stock: primary.stock,
                  reorder: primary.reorder,
                  has_out_of_stock_stock: remaining.some(
                    (entry: Record<string, unknown>) =>
                      Number(entry.stock) === 0,
                  ),
                  out_of_stock: remaining.every(
                    (entry: Record<string, unknown>) =>
                      Number(entry.stock) === 0,
                  ),
                  out_of_stock_at:
                    (
                      remaining.every(
                        (entry: Record<string, unknown>) =>
                          Number(entry.stock) === 0,
                      )
                    ) ?
                      product.out_of_stock_at
                    : null,
                  updated_at: new Date().toISOString(),
                }),
              },
            );
          } else {
            await supabaseRest(
              `products?id=eq.${encodeURIComponent(String(product.id))}`,
              { method: 'DELETE' },
            );
          }
        }
      } while (linked.length);
      await supabaseRest(`branches?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      return NextResponse.json({
        ok: true,
        deletedProducts: 0,
        deletedSales: 0,
        branchName: id,
      });
    }
    let pendingPushesForBatch: any[] = [];

    // 1. Fetch branch info for notification
    const branchDoc = await adminDb.collection('branches').doc(id).get();
    const branchName = branchDoc.exists ? branchDoc.data()?.name || id : id;

    // 2. Fetch all products linked to this branch
    const [primaryProducts, arrayProducts] = await Promise.all([
      adminDb.collection('products').where('branchId', '==', id).get(),
      adminDb
        .collection('products')
        .where('branchIds', 'array-contains', id)
        .get(),
    ]);
    const productDocs = new Map<
      string,
      FirebaseFirestore.QueryDocumentSnapshot
    >();
    [...primaryProducts.docs, ...arrayProducts.docs].forEach((doc) =>
      productDocs.set(doc.id, doc),
    );
    const productsToUpdate: Array<{
      doc: FirebaseFirestore.QueryDocumentSnapshot;
      remaining: Record<string, unknown>[];
    }> = [];
    const productsToDelete: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    for (const doc of productDocs.values()) {
      const product = doc.data();
      if (Array.isArray(product.branchStocks)) {
        const remaining = (
          product.branchStocks as Record<string, unknown>[]
        ).filter((entry) => entry.branchId !== id);
        if (remaining.length) productsToUpdate.push({ doc, remaining });
        else productsToDelete.push(doc);
      } else if (product.branchId === id) productsToDelete.push(doc);
    }
    const productCount = productDocs.size;

    // 3. Fetch all sales linked to this branch
    const salesSnap = await adminDb
      .collection('sales')
      .where('branchId', '==', id)
      .get();

    const salesCount = salesSnap.docs.length;

    // 4. Collect Cloudinary image URLs for cleanup (async, after response)
    const imageUrls: string[] = productsToDelete
      .map((d) => d.data().imageUrl as string)
      .filter((url) => url && url.includes('cloudinary.com'));

    // 5. Batch-delete all products + sales + the branch in Firestore batches
    const BATCH_SIZE = 499; // Firestore limit is 500 ops per batch
    const allProductDocs = [...productsToDelete];
    const allSalesDocs = [...salesSnap.docs];

    for (let i = 0; i < productsToUpdate.length; i += BATCH_SIZE) {
      const batch = adminDb.batch();
      for (const { doc, remaining } of productsToUpdate.slice(
        i,
        i + BATCH_SIZE,
      )) {
        const primary =
          remaining.find((entry) => entry.branchId === doc.data().branchId) ||
          remaining[0];
        batch.update(doc.ref, {
          branchStocks: remaining,
          branchIds: remaining.map((entry) => entry.branchId),
          branchId: primary.branchId,
          stock: primary.stock,
          reorder: primary.reorder,
          hasOutOfStockStock: remaining.some(
            (entry) => Number(entry.stock) === 0,
          ),
          outOfStock: remaining.every((entry) => Number(entry.stock) === 0),
          outOfStockAt:
            remaining.every((entry) => Number(entry.stock) === 0) ?
              doc.data().outOfStockAt || null
            : null,
          updatedAt: new Date().toISOString(),
        });
      }
      await batch.commit();
    }

    // Delete products in chunks (Math.max(1,...) ensures we always run at least once so the
    // branch document itself and the notification are always committed even with 0 products)
    for (
      let i = 0;
      i < Math.max(1, Math.ceil(allProductDocs.length / BATCH_SIZE));
      i++
    ) {
      const batch = adminDb.batch();
      const chunk = allProductDocs.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
      chunk.forEach((doc) => batch.delete(doc.ref));

      // Delete the branch itself and add notification in the first batch
      if (i === 0) {
        batch.delete(adminDb.collection('branches').doc(id));

        const notifRef = adminDb.collection('notifications').doc();
        const title = 'Branch Deleted';
        const message = `Branch "${branchName}" and its ${productCount} product(s) and ${salesCount} sale record(s) have been permanently deleted.`;

        batch.set(notifRef, {
          type: 'info',
          title,
          message,
          branchId: id,
          read: false,
          createdAt: new Date().toISOString(),
        });

        pendingPushesForBatch.push({
          title,
          body: message,
          icon: '/favicon.png',
          badge: '/favicon.png',
          tag: 'info',
          url: '/admin/notifications',
        });
      }

      await batch.commit();
      await Promise.allSettled(
        pendingPushesForBatch.map((p) => triggerAdminPush(p)),
      );
      pendingPushesForBatch = [];
    }

    // Delete sales in chunks (separate batches after branch/products are gone)
    for (let i = 0; i < Math.ceil(allSalesDocs.length / BATCH_SIZE); i++) {
      const batch = adminDb.batch();
      const chunk = allSalesDocs.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
      chunk.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }

    // 6. Fire-and-forget Cloudinary cleanup for all product images
    if (imageUrls.length > 0) {
      Promise.allSettled(
        imageUrls.map((url) => deleteCloudinaryImage(url)),
      ).catch((err) =>
        console.error('[Branch DELETE] Cloudinary cleanup error:', err),
      );
    }

    return NextResponse.json({
      ok: true,
      deletedProducts: productCount,
      deletedSales: salesCount,
      branchName,
    });
  } catch (err) {
    console.error('[Branch DELETE]', err);
    return NextResponse.json(
      { error: 'Failed to delete branch' },
      { status: 500 },
    );
  }
}
