import { NextRequest, NextResponse } from 'next/server';
import {
  getBranchSession,
  getSession,
  hasAdminAccess,
  hasPermission,
} from '@/lib/auth/session';
import {
  providerFor,
  supabaseRest,
  fromProductRow,
} from '@/lib/storage/database';
import { productForBranch } from '@/lib/products/branch-stock';

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!hasPermission(session, 'inventory'))
    return NextResponse.json(
      { error: 'Inventory access denied' },
      { status: 403 },
    );
  if (providerFor('products') !== 'supabase')
    return NextResponse.json({
      changes: [],
      cursor: Number(req.nextUrl.searchParams.get('after') || 0),
    });
  const branchSession = await getBranchSession(session.uid);
  const requested = req.nextUrl.searchParams.get('branchId');
  const branchId =
    hasAdminAccess(session) ? requested : (
      branchSession?.branchId || session.branchId
    );
  if (
    !hasAdminAccess(session) &&
    (!branchId || (requested && requested !== branchId))
  )
    return NextResponse.json(
      { error: 'Branch access denied' },
      { status: 403 },
    );
  const after = Math.max(0, Number(req.nextUrl.searchParams.get('after') || 0));
  const params = new URLSearchParams({
    select: 'id,product_id,branch_id,operation,payload,created_at',
    order: 'id.asc',
    limit: '30',
    id: `gt.${after}`,
  });
  if (branchId) params.set('branch_id', `eq.${branchId}`);
  try {
    const rows = await supabaseRest<Array<Record<string, unknown>>>(
      `product_changes?${params.toString()}`,
    );
    return NextResponse.json(
      {
        changes: rows.map((row) => ({
          id: Number(row.id),
          productId: row.product_id,
          branchId: row.branch_id,
          operation: row.operation,
          product:
            row.payload ?
              hasAdminAccess(session) ?
                fromProductRow(row.payload as Record<string, any>)
              : branchId ?
                productForBranch(
                  fromProductRow(row.payload as Record<string, any>),
                  branchId,
                )
              : null
            : null,
        })),
        cursor: rows.length ? Number(rows[rows.length - 1].id) : after,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    console.error('[Product changes] poll failed', err);
    return NextResponse.json(
      { error: 'Failed to read product changes' },
      { status: 500 },
    );
  }
}
