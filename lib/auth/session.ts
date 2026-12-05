import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { getAdminDb } from '@/lib/firebase/admin';
import { siteConfig } from '@/lib/site-config';
import {
  providerFor,
  supabaseAuthUser,
  supabaseRest,
} from '@/lib/storage/database';

const SESSION_COOKIE = 'inv_session';
const BRANCH_COOKIE = 'inv_branch';
export interface SessionPayload {
  uid: string;
  role: 'admin' | 'staff' | 'developer';
  name: string;
  email: string;
  branchId?: string;
  access?:
    | 'staff-all'
    | 'staff-view'
    | 'admin-all'
    | 'admin-inventory'
    | 'admin-stats'
    | 'admin-sales';
  deviceToken?: string;
  exp?: number;
  authProvider?: 'firebase' | 'supabase';
  accessToken?: string;
}
export interface BranchSession {
  branchId: string;
  branchName: string;
  uid?: string;
  workerId?: string;
  workerName?: string;
}

function secret() {
  const configured = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production' && (!configured || configured.length < 32))
    throw new Error('Set SESSION_SECRET to a random value with at least 32 characters before production.');
  const value = configured || process.env.FIREBASE_ADMIN_PRIVATE_KEY;
  if (!value)
    throw new Error(
      'Set SESSION_SECRET to a high entropy secret before enabling authenticated routes.',
    );
  return value;
}
function seal(value: unknown) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = createHmac('sha256', secret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}
function open<T>(raw?: string): T | null {
  if (!raw) return null;
  try {
    const [payload, signature] = raw.split('.');
    if (!payload || !signature) return null;
    const expected = createHmac('sha256', secret()).update(payload).digest();
    const supplied = Buffer.from(signature, 'base64url');
    if (
      expected.length !== supplied.length ||
      !timingSafeEqual(expected, supplied)
    )
      return null;
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as T & { exp?: number };
    if (parsed.exp && parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
  maxAge,
});

async function clearBranchIfAssignmentChanged(
  uid: string,
  assignedBranchId?: string,
) {
  const jar = await cookies();
  const branch = open<BranchSession & { exp: number }>(
    jar.get(BRANCH_COOKIE)?.value,
  );
  if (branch?.uid === uid && branch.branchId !== assignedBranchId)
    jar.delete(BRANCH_COOKIE);
}

export async function getSession() {
  const jar = await cookies();
  const signed = open<SessionPayload>(jar.get(SESSION_COOKIE)?.value);
  if (!signed) return null;
  if (providerFor('access') === 'supabase') {
    if (!signed.accessToken || signed.authProvider !== 'supabase') return null;
    const authUser = await supabaseAuthUser(signed.accessToken);
    if (!authUser || authUser.id !== signed.uid) return null;
    const records = await supabaseRest<Array<Record<string, unknown>>>(
      `user_access?select=user_id,email,name,role,access,branch_id,active&user_id=eq.${encodeURIComponent(signed.uid)}&limit=1`,
    );
    const record = records[0];
    if (!record || record.active === false) return null;
    const role =
      (
        authUser.email?.toLowerCase() ===
        siteConfig.branding.developer.email.toLowerCase()
      ) ?
        'developer'
      : record.role;
    if (!['admin', 'staff', 'developer'].includes(String(role))) return null;
    const assignedBranchId =
      typeof record.branch_id === 'string' ? record.branch_id : undefined;
    await clearBranchIfAssignmentChanged(signed.uid, assignedBranchId);
    return {
      ...signed,
      role,
      email: String(record.email || authUser.email || signed.email),
      name: String(record.name || signed.name),
      access: String(
        record.access ||
          (role === 'admin' || role === 'developer' ?
            'admin-all'
          : 'staff-all'),
      ),
      branchId: assignedBranchId,
    } as SessionPayload;
  }
  // Recheck the one authenticated user record so role removals take effect on
  // every protected API request, without loading the complete access list.
  const db = getAdminDb();
  if (!db) return null;
  const userDoc = await db.collection('users').doc(signed.uid).get();
  if (!userDoc.exists) return null;
  const current = userDoc.data()!;
  if (current.disabled === true || current.active === false) return null;
  if (siteConfig.singleLogin && (!signed.deviceToken || current.deviceToken !== signed.deviceToken)) return null;
  const role =
    (
      current.role === 'developer' ||
      current.email?.toLowerCase() ===
        siteConfig.branding.developer.email.toLowerCase()
    ) ?
      'developer'
    : current.role;
  if (!['admin', 'staff', 'developer'].includes(role)) return null;
  const assignedBranchId =
    typeof current.branchId === 'string' ? current.branchId : undefined;
  await clearBranchIfAssignmentChanged(signed.uid, assignedBranchId);
  return {
    ...signed,
    role,
    name: current.name || signed.name,
    email: current.email || signed.email,
    branchId: assignedBranchId,
    access:
      current.access ||
      (role === 'admin' || role === 'developer' ? 'admin-all' : 'staff-all'),
  } as SessionPayload;
}
export async function setSession(payload: SessionPayload) {
  const jar = await cookies();
  jar.set(
    SESSION_COOKIE,
    seal({ ...payload, exp: Date.now() + 8 * 60 * 60 * 1000 }),
    cookieOptions(8 * 60 * 60),
  );
}

export async function getBranchSession(expectedUid?: string) {
  const jar = await cookies();
  const branch = open<BranchSession & { exp: number }>(
    jar.get(BRANCH_COOKIE)?.value,
  );
  if (expectedUid && branch?.uid !== expectedUid) return null;
  if (!branch) return null;
  if (!(await isBranchEnabled(branch.branchId))) {
    jar.delete(BRANCH_COOKIE);
    return null;
  }
  return branch;
}

const branchEnabledCache = new Map<
  string,
  { enabled: boolean; until: number }
>();
async function isBranchEnabled(branchId: string): Promise<boolean> {
  const now = Date.now();
  const cached = branchEnabledCache.get(branchId);
  if (cached && cached.until > now) return cached.enabled;
  let enabled = false;
  try {
    if (providerFor('branches') === 'supabase') {
      const rows = await supabaseRest<Array<Record<string, unknown>>>(
        `branches?select=id,is_active&id=eq.${encodeURIComponent(branchId)}&limit=1`,
      );
      enabled = !!rows[0] && rows[0].is_active !== false;
    } else {
      const db = getAdminDb();
      const doc =
        db ? await db.collection('branches').doc(branchId).get() : null;
      enabled = !!doc?.exists && doc.data()?.isActive !== false;
    }
  } catch {
    enabled = false;
  }
  if (branchEnabledCache.size > 256) branchEnabledCache.clear();
  branchEnabledCache.set(branchId, { enabled, until: now + 15_000 });
  return enabled;
}
export async function setBranchSession(payload: BranchSession, uid: string) {
  const jar = await cookies();
  jar.set(
    BRANCH_COOKIE,
    seal({ ...payload, uid, exp: Date.now() + 8 * 60 * 60 * 1000 }),
    cookieOptions(8 * 60 * 60),
  );
}
export async function clearBranchSession() {
  (await cookies()).delete(BRANCH_COOKIE);
}
export async function clearSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(BRANCH_COOKIE);
}
export const hasAdminAccess = (session: SessionPayload | null) =>
  !!session && (session.role === 'admin' || session.role === 'developer');
export type AccessArea =
  | 'inventory'
  | 'sales'
  | 'stats'
  | 'branches'
  | 'users'
  | 'notifications'
  | 'push';
export function hasPermission(
  session: SessionPayload | null,
  area: AccessArea,
) {
  if (!session) return false;
  if (
    session.role === 'developer' ||
    (session.role === 'admin' && session.access === 'admin-all')
  )
    return true;
  const role =
    session.access || (session.role === 'admin' ? 'admin-all' : 'staff-all');
  const grants: Record<string, AccessArea[]> = {
    'admin-inventory': ['inventory'],
    'admin-stats': ['stats'],
    'admin-sales': ['sales'],
    'staff-all': ['inventory', 'sales'],
    'staff-view': ['inventory'],
  };
  return grants[role]?.includes(area) || false;
}
