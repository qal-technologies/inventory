import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import admin from 'firebase-admin';
import { getSession, getBranchSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { fetchLimit } from '@/lib/site-config';

// GET sales — optionally filtered by branchId, month, limit, and lastId
export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!hasPermission(session,'sales') && !hasPermission(session,'stats')) return NextResponse.json({ error:'Sales access denied' }, { status:403 });
    const { searchParams } = new URL(req.url);
    const requestedBranch = searchParams.get('branchId');
    const branchSession = await getBranchSession(session.uid);
    if (!hasAdminAccess(session) && !branchSession) return NextResponse.json({ error: 'Branch selection required' }, { status: 403 });
    const branchId = hasAdminAccess(session) ? requestedBranch : branchSession!.branchId;
    if (!hasAdminAccess(session) && requestedBranch && requestedBranch !== branchId) return NextResponse.json({ error: 'Branch access denied' }, { status: 403 });
    const month = searchParams.get('month'); // YYYY-MM
    const limitCount = fetchLimit('sales', Number(searchParams.get('limit') || 20));
    const lastId = searchParams.get('lastId');

    let baseQuery: any = adminDb.collection('sales');

    if (branchId) {
      baseQuery = baseQuery.where('branchId', '==', branchId);
    }

    if (month) {
      // Create start and end range for the month
      const start = `${month}-01T00:00:00.000Z`;
      const nextMonthDate = new Date(month + '-01');
      nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
      const end = nextMonthDate.toISOString();

      baseQuery = baseQuery
        .where('createdAt', '>=', start)
        .where('createdAt', '<', end);
    }

    // Robust query for sales
    let sales = [];
    try {
      let qWithSort = baseQuery.orderBy('createdAt', 'desc').limit(limitCount);
      if (lastId) {
        const lastDoc = await adminDb.collection('sales').doc(lastId).get();
        if (lastDoc.exists) qWithSort = qWithSort.startAfter(lastDoc);
      }
      const snap = await qWithSort.get();
      sales = snap.docs.map((d:any) => ({ id: d.id, ...d.data() }));
    } catch (err: any) {
      console.warn(
        '[Sales API] OrderBy failed, falling back to manual sort',
        err.message,
      );
      let qFallback = baseQuery.limit(limitCount * 5);
      if (lastId) {
        const lastDoc = await adminDb.collection('sales').doc(lastId).get();
        if (lastDoc.exists) qFallback = qFallback.startAfter(lastDoc);
      }
      const snap = await qFallback.get();
      sales = snap.docs.map((d:any) => ({ id: d.id, ...d.data() }));
      sales.sort((a: any, b: any) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });
      sales = sales.slice(0, limitCount);
    }

    // Optimize calculations by reading pre-calculated stats document
    let statsId = 'all_all';
    if (branchId && month) {
      statsId = `branch_${branchId}_month_${month}`;
    } else if (branchId) {
      statsId = `branch_${branchId}`;
    } else if (month) {
      statsId = `month_${month}`;
    }

    const statsRef = adminDb.collection('sales_stats').doc(statsId);
    const statsDoc = await statsRef.get();

    let stats;
    if (statsDoc.exists && statsDoc.data()?.initialized === true) {
      const sData = statsDoc.data()!;
      stats = {
        totalRevenue: sData.totalRevenue || 0,
        totalProfit: sData.totalProfit || 0,
        totalDiscount: sData.totalDiscount || 0,
        count: sData.count || 0,
      };
    } else {
      // Bootstrap once with Firestore's server-side aggregation. This does not
      // download/scan sale documents. The cutoff plus counter delta preserves
      // sales committed while the aggregate query is running.
      const cutoff = new Date().toISOString();
      let aggregateQuery: any = adminDb.collection('sales').where('createdAt', '<', cutoff);
      if (branchId) aggregateQuery = aggregateQuery.where('branchId', '==', branchId);
      if (month) {
        const start = `${month}-01T00:00:00.000Z`;
        const nextMonthDate = new Date(`${month}-01`);
        nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
        aggregateQuery = aggregateQuery.where('createdAt', '>=', start).where('createdAt', '<', nextMonthDate.toISOString());
      }
      const counter = statsDoc.data() || {};
      const before = {
        totalRevenue: Number(counter.totalRevenue) || 0,
        totalProfit: Number(counter.totalProfit) || 0,
        totalDiscount: Number(counter.totalDiscount) || 0,
        count: Number(counter.count) || 0,
      };
      const aggregate = await aggregateQuery.aggregate({
        totalRevenue: admin.firestore.AggregateField.sum('total'),
        totalProfit: admin.firestore.AggregateField.sum('profit'),
        totalDiscount: admin.firestore.AggregateField.sum('discount'),
        count: admin.firestore.AggregateField.count(),
      }).get();
      const baseline = aggregate.data();
      await adminDb.runTransaction(async (transaction: FirebaseFirestore.Transaction) => {
        const latestDoc = await transaction.get(statsRef);
        const latest = latestDoc.data() || {};
        if (latest.initialized === true) return;
        transaction.set(statsRef, {
          initialized: true,
          totalRevenue: Number(baseline.totalRevenue || 0) + ((Number(latest.totalRevenue) || 0) - before.totalRevenue),
          totalProfit: Number(baseline.totalProfit || 0) + ((Number(latest.totalProfit) || 0) - before.totalProfit),
          totalDiscount: Number(baseline.totalDiscount || 0) + ((Number(latest.totalDiscount) || 0) - before.totalDiscount),
          count: Number(baseline.count || 0) + ((Number(latest.count) || 0) - before.count),
          initializedAt: new Date().toISOString(),
        }, { merge: true });
      });
      const initialized = (await statsRef.get()).data() || {};
      stats = {
        totalRevenue: Number(initialized.totalRevenue) || 0,
        totalProfit: Number(initialized.totalProfit) || 0,
        totalDiscount: Number(initialized.totalDiscount) || 0,
        count: Number(initialized.count) || 0,
      };
    }

    let todayStats = null;
    if (searchParams.get('includeTodayStats') === 'true') {
      const today = new Date().toISOString().slice(0, 10);
      const tomorrow = new Date(`${today}T00:00:00.000Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      let todayQuery: any = adminDb.collection('sales')
        .where('createdAt', '>=', `${today}T00:00:00.000Z`)
        .where('createdAt', '<', tomorrow.toISOString());
      if (branchId) todayQuery = todayQuery.where('branchId', '==', branchId);
      const aggregate = await todayQuery.aggregate({
        totalRevenue: admin.firestore.AggregateField.sum('total'),
        totalProfit: admin.firestore.AggregateField.sum('profit'),
        count: admin.firestore.AggregateField.count(),
      }).get();
      todayStats = aggregate.data();
    }

    return NextResponse.json({
      sales,
      stats,
      todayStats,
      hasMore: sales.length === limitCount,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Failed to fetch sales' }, { status: 500 });
  }
}
