import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, getBranchSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';

/**
 * GET /api/sales/months
 * Returns a unique list of months (YYYY-MM) that have sales records.
 * Capped at 100 docs — enough to cover all months ever needed.
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!hasPermission(session,'sales') && !hasPermission(session,'stats')) return NextResponse.json({error:'Sales access denied'}, {status:403});
    const { searchParams } = new URL(req.url);
    const requestedBranch = searchParams.get('branchId');
    const branchSession = await getBranchSession(session.uid);
    if (!hasAdminAccess(session) && !branchSession) return NextResponse.json({ error: 'Branch selection required' }, { status: 403 });
    const branchId = hasAdminAccess(session) ? requestedBranch : branchSession!.branchId;
    if (!hasAdminAccess(session) && requestedBranch && requestedBranch !== branchId) return NextResponse.json({ error: 'Branch access denied' }, { status: 403 });

    // Build query — type as any to avoid firebase-admin type namespace issues
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = adminDb.collection('sales');

    if (branchId) {
      q = q.where('branchId', '==', branchId);
    }

    // Keep this picker query bounded; recent month options cover normal reporting.
    q = q
      .orderBy('createdAt', 'desc')
      .limit(30);

    const snap = await q.select('createdAt').get();

    const monthsSet = new Set<string>();
    snap.docs.forEach((d: { data: () => Record<string, unknown> }) => {
      const createdAt = d.data().createdAt;
      if (createdAt && typeof createdAt === 'string') {
        monthsSet.add(createdAt.substring(0, 7)); // YYYY-MM
      }
    });

    const months = Array.from(monthsSet).sort().reverse();

    return NextResponse.json(months);
  } catch (err) {
    console.error('[API Error] Failed to fetch sale months:', err);
    return NextResponse.json({ error: 'Failed to fetch months' }, { status: 500 });
  }
}
