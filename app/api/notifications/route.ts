import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getSession, getBranchSession, hasAdminAccess, hasPermission } from '@/lib/auth/session';
import { triggerAdminPush } from '@/lib/push/triggerPush';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session)
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!hasPermission(session,'notifications') && !hasPermission(session,'inventory') && !hasPermission(session,'sales')) return NextResponse.json({error:'Notification access denied'}, {status:403});

    const { searchParams } = new URL(req.url);
    const requestedBranch = searchParams.get('branchId');
    const branchSession = await getBranchSession(session.uid);
    if (!hasAdminAccess(session) && !branchSession) return NextResponse.json({ error: 'Branch selection required' }, { status: 403 });
    const branchId = hasAdminAccess(session) ? requestedBranch : branchSession!.branchId;
    if (!hasAdminAccess(session) && requestedBranch && requestedBranch !== branchId) return NextResponse.json({ error: 'Branch access denied' }, { status: 403 });
    const limitCount = Math.max(1, Math.min(30, Number(searchParams.get('limit') || 20)));
    const lastId = searchParams.get('lastId');

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q: any = adminDb.collection('notifications');

    if (branchId) {
      q = q.where('branchId', '==', branchId);
    }

    // Robust query for notifications
    let notifications = [];
    try {
      let qWithSort = q.orderBy('createdAt', 'desc').limit(limitCount);
      if (lastId) {
        const lastDoc = await adminDb
          .collection('notifications')
          .doc(lastId)
          .get();
        if (lastDoc.exists) qWithSort = qWithSort.startAfter(lastDoc);
      }
      const snap = await qWithSort.get();
      notifications = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    } catch (err: any) {
      console.warn(
        '[Notifications API] OrderBy failed, falling back to manual sort',
        err.message,
      );
      let qFallback = q.limit(limitCount * 5);
      if (lastId) {
        const lastDoc = await adminDb
          .collection('notifications')
          .doc(lastId)
          .get();
        if (lastDoc.exists) qFallback = qFallback.startAfter(lastDoc);
      }
      const snap = await qFallback.get();
      notifications = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
      notifications.sort((a: any, b: any) => {
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bTime - aTime;
      });
      notifications = notifications.slice(0, limitCount);
    }

    return NextResponse.json({
      notifications,
      hasMore: notifications.length === limitCount,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: 'Failed to fetch notifications' },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSession();
    if (!hasAdminAccess(session) || !hasPermission(session,'notifications')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await req.json();
    if (!id)
      return NextResponse.json(
        { error: 'Missing notification id' },
        { status: 400 },
      );

    await adminDb.collection('notifications').doc(id).update({ read: true });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: 'Failed to mark notification as read' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!hasAdminAccess(session) || !hasPermission(session,'notifications')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const { title, message, type = 'info', branchId } = body;

    if (!title || !message) {
      return NextResponse.json(
        { error: 'title and message are required' },
        { status: 400 },
      );
    }

    // AUTOMATIC CLEANUP: Delete notifications older than 7 days
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const oneWeekAgoIso = oneWeekAgo.toISOString();

    const oldNotifsSnap = await adminDb
      .collection('notifications')
      .where('createdAt', '<', oneWeekAgoIso)
      .limit(50) // cap to 50 per cleanup call — prevents unbounded reads
      .get();

    if (!oldNotifsSnap.empty) {
      const batch = adminDb.batch();
      oldNotifsSnap.docs.forEach((doc: any) => {
        batch.delete(doc.ref);
      });
      await batch.commit();
      console.log(`[Cleanup] Deleted ${oldNotifsSnap.size} old notifications`);
    }

    const ref = await adminDb.collection('notifications').add({
      title,
      message,
      type,
      branchId: branchId ?? null,
      read: false,
      createdAt: new Date().toISOString(),
    });

    // Fire push to all admins
    await triggerAdminPush({
      title,
      body: message,
      icon: '/favicon.png',
      badge: '/favicon.png',
      tag: type,
      url: '/admin/notifications',
    });

    return NextResponse.json({ id: ref.id }, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: 'Failed to create notification' },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!hasAdminAccess(session) || !hasPermission(session,'notifications'))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await req.json();

  // Fetch the notification
  const doc = await adminDb.collection('notifications').doc(id).get();
  if (!doc.exists) {
    return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  }

  // Delete from Firestore
  await adminDb.collection('notifications').doc(id).delete();

  return NextResponse.json({ ok: true });
}
