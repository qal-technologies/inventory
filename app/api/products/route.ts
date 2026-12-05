import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import {
  getSession,
  getBranchSession,
  hasAdminAccess,
  hasPermission,
} from '@/lib/auth/session';
import { triggerBranchPush } from '@/lib/push/triggerPush';
import {
  ValidationError,
  AuthorizationError,
  formatErrorResponse,
  logError,
  handleFirebaseError,
} from '@/lib/error-handler';
import { siteConfig, fetchLimit } from '@/lib/site-config';
import {
  providerFor,
  supabaseRest,
  fromProductRow,
  toProductRow,
} from '@/lib/storage/database';
import { productForBranch } from '@/lib/products/branch-stock';
import type { Product } from '@/lib/firebase/converters';

/**
 * GET /api/products?branchId=xxx&limit=20&lastId=xxx
 * Fetch products with pagination and optional branch filter
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) throw new AuthorizationError('Authentication required');
    if (!hasPermission(session, 'inventory'))
      throw new AuthorizationError('Inventory access denied');
    const { searchParams } = new URL(req.url);
    const requestedBranch = searchParams.get('branchId');
    const branchSession = await getBranchSession(session.uid);
    if (!hasAdminAccess(session) && !branchSession)
      throw new AuthorizationError('Branch selection required');
    const branchId =
      hasAdminAccess(session) ? requestedBranch : branchSession!.branchId;
    if (
      !hasAdminAccess(session) &&
      requestedBranch &&
      requestedBranch !== branchId
    )
      throw new AuthorizationError('Branch access denied');
    const limitCount = fetchLimit(
      'products',
      Number(searchParams.get('limit') || 20),
    );
    const lastId = searchParams.get('lastId');

    if (providerFor('products') === 'supabase') {
      const cursorRows = await supabaseRest<Array<Record<string, unknown>>>(
        'product_changes?select=id&order=id.desc&limit=1',
      );
      const changeCursor = Number(cursorRows[0]?.id || 0);
      const params = new URLSearchParams({
        select: '*',
        order: 'created_at.desc,id.asc',
        limit: String(limitCount),
      });
      const branchFilter =
        branchId ?
          [`branch_id.eq.${branchId}`, `branch_ids.cs.{${branchId}}`]
        : [];
      if (lastId) {
        const cursorRows = await supabaseRest<Array<Record<string, unknown>>>(
          `products?select=id,created_at&id=eq.${encodeURIComponent(lastId)}&limit=1`,
        );
        if (cursorRows[0]) {
          const created = String(cursorRows[0].created_at);
          const cursorFilter = [
            `created_at.lt.${created}`,
            `and(created_at.eq.${created},id.gt.${lastId})`,
          ];
          // Compose branch scope and keyset pagination in one PostgREST OR.
          // Separate `or` parameters overwrite each other in PostgREST clients.
          const combined =
            branchFilter.length ?
              branchFilter.flatMap((scope) =>
                cursorFilter.map((cursor) => `and(${scope},${cursor})`),
              )
            : cursorFilter;
          params.set('or', `(${combined.join(',')})`);
        }
      } else if (branchFilter.length)
        params.set('or', `(${branchFilter.join(',')})`);
      const rows = await supabaseRest<Array<Record<string, unknown>>>(
        `products?${params.toString()}`,
      );
      const products = rows
        .map(fromProductRow)
        .flatMap((product) =>
          branchId ?
            [productForBranch(product, branchId)].filter(Boolean)
          : [product],
        );
      return NextResponse.json(products, {
        headers: {
          'Cache-Control': 'private, no-store',
          'X-Product-Change-Cursor': String(changeCursor),
        },
      });
    }

    // Validation
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = adminDb.collection('products');

    if (branchId) q = q.where('branchIds', 'array-contains', branchId);

    // Robust query with automatic fallback for missing indexes
    let products = [];
    try {
      let qWithSort = q.orderBy('createdAt', 'desc').limit(limitCount);
      if (lastId) {
        const lastDoc = await adminDb.collection('products').doc(lastId).get();
        if (lastDoc.exists) qWithSort = qWithSort.startAfter(lastDoc);
      }
      const snap = await qWithSort.get();
      products = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    } catch (err: any) {
      // Fallback: If orderBy fails (e.g. missing index), fetch more and sort in-memory
      console.warn(
        '[Products API] OrderBy failed, falling back to manual sort',
        err.message,
      );
      let qFallback = q.limit(limitCount * 5); // Fetch more for better sorting
      if (lastId) {
        const lastDoc = await adminDb.collection('products').doc(lastId).get();
        if (lastDoc.exists) qFallback = qFallback.startAfter(lastDoc);
      }
      const snap = await qFallback.get();
      products = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
      products.sort((a: any, b: any) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });
      products = products.slice(0, limitCount);
    }

    console.log('[Products API] Fetched products', {
      branchId: branchId || 'all',
      limit: limitCount,
      count: products.length,
      hasMore: products.length === limitCount,
    });

    if (branchId) {
      const legacySnap = await adminDb
        .collection('products')
        .where('branchId', '==', branchId)
        .limit(limitCount)
        .get();
      const known = new Set(products.map((product: any) => product.id));
      products.push(
        ...legacySnap.docs
          .filter((doc: any) => !known.has(doc.id))
          .map((doc: any) => ({ id: doc.id, ...doc.data() })),
      );
      products = products.slice(0, limitCount);
    }
    const branchScopedProducts =
      branchId ?
        products.flatMap((product: any) => {
          const scoped = productForBranch(product as Product, branchId);
          return scoped ? [scoped] : [];
        })
      : products;
    return NextResponse.json(branchScopedProducts, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    const appError =
      err instanceof Error ?
        handleFirebaseError(err)
      : formatErrorResponse(err);
    logError(err, {
      endpoint: '/api/products',
      method: 'GET',
    });

    return NextResponse.json(
      formatErrorResponse(err, process.env.NODE_ENV === 'development'),
      { status: appError.status || 500 },
    );
  }
}

/**
 * POST /api/products
 * Create new product with immediate stock alert notifications
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      throw new AuthorizationError('Authentication required');
    }
    if (!hasAdminAccess(session) || !hasPermission(session, 'inventory')) {
      throw new AuthorizationError('Admin role required');
    }

    const body = await req.json();
    const {
      name,
      description,
      imageUrl,
      sellingPrice,
      buyingPrice,
      stock,
      branchId,
      category,
      reorder,
    } = body;

    // Validation
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 160 ||
      sellingPrice == null ||
      buyingPrice == null ||
      !branchId
    ) {
      throw new ValidationError(
        'Missing required fields: name, sellingPrice, buyingPrice, branchId',
      );
    }

    if (
      typeof sellingPrice !== 'number' ||
      !Number.isFinite(sellingPrice) ||
      sellingPrice < 0
    ) {
      throw new ValidationError('sellingPrice must be a non-negative number');
    }

    if (
      typeof buyingPrice !== 'number' ||
      !Number.isFinite(buyingPrice) ||
      buyingPrice < 0
    ) {
      throw new ValidationError('buyingPrice must be a non-negative number');
    }

    const now = new Date().toISOString();
    const branchStocks =
      siteConfig.multiBranchStock && Array.isArray(body.branchStocks) ?
        body.branchStocks
      : [{ branchId: Array.isArray(branchId) ? branchId[0] : branchId, stock }];
    const normalizedStocks = branchStocks
      .map((entry: { branchId: unknown; stock: unknown }) => ({
        branchId: String(entry.branchId || '').trim(),
        stock: Number(entry.stock),
      }))
      .filter((entry: { branchId: string; stock: number }) => entry.branchId);
    if (
      !normalizedStocks.length ||
      normalizedStocks.length > 8 ||
      normalizedStocks.some(
        (entry: { branchId: string; stock: number }) =>
          !Number.isSafeInteger(entry.stock) || entry.stock < 0,
      )
    ) {
      throw new ValidationError(
        'Provide valid non-negative stock values for up to 8 branches',
      );
    }
    if (
      new Set(
        normalizedStocks.map((entry: { branchId: string }) => entry.branchId),
      ).size !== normalizedStocks.length
    )
      throw new ValidationError('Each branch can only be selected once');
    const reorderPoint = Number(reorder) || 0;
    if (!Number.isSafeInteger(reorderPoint) || reorderPoint < 0)
      throw new ValidationError(
        'Restock point must be a non-negative whole number',
      );
    if (
      normalizedStocks.some(
        (entry: { branchId: string; stock: number }) =>
          reorderPoint > entry.stock,
      )
    )
      throw new ValidationError(
        'Restock point cannot be greater than stock for any selected branch',
      );
    const productId = crypto.randomUUID();
    const stockEntries: Array<{
      branchId: string;
      stock: number;
      reorder: number;
      outOfStock: boolean;
      outOfStockAt: string | null;
    }> = normalizedStocks.map((entry: { branchId: string; stock: number }) => ({
      branchId: entry.branchId,
      stock: entry.stock,
      reorder: reorderPoint,
      outOfStock: entry.stock === 0,
      outOfStockAt: entry.stock === 0 ? now : null,
    }));
    if (providerFor('products') === 'supabase') {
      const branchIds: string[] = normalizedStocks.map(
        (entry: { branchId: string }) => entry.branchId,
      );
      const existingBranches = await supabaseRest<
        Array<Record<string, unknown>>
      >(
        `branches?select=id,is_active&id=in.(${branchIds.map(encodeURIComponent).join(',')})`,
      );
      if (
        new Set(
          existingBranches
            .filter((branch) => branch.is_active !== false)
            .map((branch) => String(branch.id)),
        ).size !== branchIds.length
      )
        throw new ValidationError(
          'One or more selected branches do not exist or are disabled',
        );
      const record = toProductRow({
        id: productId,
        branchIds,
        branchStocks: stockEntries,
        name: String(name).trim(),
        description: description ? String(description).trim() : '',
        imageUrl:
          siteConfig.imageUpload && imageUrl ? String(imageUrl).trim() : '',
        sellingPrice: Number(sellingPrice),
        buyingPrice: Number(buyingPrice),
        reorder: Math.max(0, Number(reorder) || 0),
        stock: stockEntries[0].stock,
        branchId: branchIds[0],
        category: category ? String(category).trim() : 'General',
        outOfStock: stockEntries.every((entry) => entry.stock === 0),
        outOfStockAt:
          stockEntries.every((entry) => entry.stock === 0) ? now : null,
        hasOutOfStockStock: stockEntries.some((entry) => entry.stock === 0),
        createdAt: now,
        updatedAt: now,
      });
      const inserted = await supabaseRest<Array<Record<string, unknown>>>(
        'products?select=*',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify([record]),
        },
      );
      const first = fromProductRow(inserted[0] || record);
      return NextResponse.json(
        {
          id: first.id,
          name,
          branchIds,
          branchStocks: stockEntries,
          createdCount: 1,
        },
        { status: 201 },
      );
    }
    const branchDocs = await adminDb.getAll(
      ...normalizedStocks.map((entry: { branchId: string }) =>
        adminDb.collection('branches').doc(entry.branchId),
      ),
    );
    if (
      branchDocs.some(
        (branch: FirebaseFirestore.DocumentSnapshot) =>
          !branch.exists || branch.data()?.isActive === false,
      )
    )
      throw new ValidationError(
        'One or more selected branches do not exist or are disabled',
      );
    const docRef = adminDb.collection('products').doc(productId);
    const product = {
      name: String(name).trim(),
      nameLower: String(name).trim().toLowerCase(),
      description: description ? String(description).trim() : '',
      imageUrl:
        siteConfig.imageUpload && imageUrl ? String(imageUrl).trim() : '',
      sellingPrice: Number(sellingPrice),
      buyingPrice: Number(buyingPrice),
      reorder: reorderPoint,
      stock: stockEntries[0].stock,
      branchId: stockEntries[0].branchId,
      branchIds: stockEntries.map(
        (entry: { branchId: string }) => entry.branchId,
      ),
      branchStocks: stockEntries,
      hasOutOfStockStock: stockEntries.some(
        (entry: { stock: number }) => entry.stock === 0,
      ),
      category: category ? String(category).trim() : 'General',
      outOfStock: stockEntries.every(
        (entry: { stock: number }) => entry.stock === 0,
      ),
      outOfStockAt:
        stockEntries.every((entry: { stock: number }) => entry.stock === 0) ?
          now
        : null,
      createdAt: now,
      updatedAt: now,
    };
    await docRef.set(product);

    const stockVal = normalizedStocks[0].stock;
    const reorderVal = Math.max(1, Number(reorder) || 5);

    // Send immediate stock alert if needed (with 30-second dedup)
    if (stockVal <= reorderVal) {
      const title = stockVal === 0 ? 'Out of Stock' : 'Low Stock Alert';
      const message = `${name} has been added with ${stockVal} units at branch ${branchId}`;

      try {
        await triggerBranchPush(normalizedStocks[0].branchId, docRef.id, {
          title,
          body: message,
          icon: '/favicon.png',
          badge: '/favicon.png',
          tag: stockVal === 0 ? 'danger' : 'warning',
          url: '/admin/products',
        });
      } catch (err) {
        console.error('[Product API] Failed to send notification', err);
        // Don't fail product creation if notification fails
      }
    }

    console.log('[Products API] Created product', {
      productId: docRef.id,
      name,
      branchId,
      stock: stockVal,
    });

    return NextResponse.json(
      { id: docRef.id, name, branchId },
      { status: 201 },
    );
  } catch (err) {
    const errorResponse = formatErrorResponse(
      err,
      process.env.NODE_ENV === 'development',
    );
    logError(err, {
      endpoint: '/api/products',
      method: 'POST',
    });

    return NextResponse.json(errorResponse, {
      status: errorResponse.status,
    });
  }
}
