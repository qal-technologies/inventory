import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { siteConfig } from '@/lib/site-config';

export type DataKind =
  | 'products'
  | 'branches'
  | 'access'
  | 'sales'
  | 'stats'
  | 'notifications';
export type DatabaseProvider = 'mock' | 'firebase' | 'supabase';

/** Catalog/branch/access reads use Supabase in dual mode; sales and aggregates stay in Firebase. */
export function providerFor(kind: DataKind): DatabaseProvider {
  if (siteConfig.useMock) return 'mock';
  if ((siteConfig.Db2Use || 1) < 2) return 'firebase';
  return ['products', 'branches', 'access'].includes(kind) ? 'supabase' : (
      'firebase'
    );
}

function supabaseUrl() {
  const value =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) throw new Error('Set SUPABASE_URL on the server.');
  return value.replace(/\/$/, '');
}
function serviceKey() {
  const value = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY on the server.');
  return value;
}
function publicKey() {
  const value =
    process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!value) throw new Error('Set SUPABASE_ANON_KEY for Supabase Auth.');
  return value;
}
let serviceClient: ReturnType<typeof createClient> | undefined;
function getServiceClient() {
  if (!serviceClient)
    serviceClient = createClient(supabaseUrl(), serviceKey(), {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
  return serviceClient;
}
function getPublicClient() {
  return createClient(supabaseUrl(), publicKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
function parseJson(body: RequestInit['body']) {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
}
function inValues(raw: string) {
  return raw
    .slice(1, -1)
    .split(/,(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)/)
    .map((value) => value.replace(/^"|"$/g, ''));
}
function applyFilter(query: unknown, key: string, raw: string) {
  // Supabase's builder is dynamically composed from the same bounded filters
  // used by the API routes. The query path remains server-only.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = query;
  const dot = raw.indexOf('.');
  if (dot < 1) throw new Error(`Invalid Supabase filter: ${key}`);
  const op = raw.slice(0, dot),
    value = raw.slice(dot + 1);
  switch (op) {
    case 'eq':
      q = q.eq(key, value);
      break;
    case 'neq':
      q = q.neq(key, value);
      break;
    case 'gt':
      q = q.gt(key, value);
      break;
    case 'gte':
      q = q.gte(key, value);
      break;
    case 'lt':
      q = q.lt(key, value);
      break;
    case 'lte':
      q = q.lte(key, value);
      break;
    case 'ilike':
      q = q.ilike(key, value.replace(/^\*/, '%').replace(/\*$/, '%'));
      break;
    case 'like':
      q = q.like(key, value.replace(/^\*/, '%').replace(/\*$/, '%'));
      break;
    case 'in':
      q = q.in(key, inValues(value));
      break;
    case 'cs':
      q = q.contains(
        key,
        value.startsWith('{') && value.endsWith('}') ?
          value.slice(1, -1).split(',')
        : inValues(value),
      );
      break;
    default:
      throw new Error(`Unsupported Supabase filter operator: ${op}`);
  }
  return q;
}
/**
 * A small compatibility adapter for the app's existing PostgREST query strings,
 * executed through the official Supabase JS SDK and its typed query/auth clients.
 * The service-role client is isolated in this server-only module.
 */
export async function supabaseRest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const [resource, queryString = ''] = path.split('?');
  const method = (init.method || 'GET').toUpperCase();
  const payload = parseJson(init.body);
  const service = getServiceClient();
  if (resource.startsWith('rpc/')) {
    const functionName = resource.slice(4);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await (service as any).rpc(functionName, payload || {});
    if (result.error)
      throw new Error(
        `Supabase ${functionName} failed: ${result.error.message}`,
      );
    return result.data as T;
  }
  const tableName = resource;
  const params = new URLSearchParams(queryString);
  const select = params.get('select') || '*';
  const prefer = String(
    (init.headers as Record<string, string> | undefined)?.Prefer || '',
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table: any = (service as any).from(tableName);
  let query: any;
  if (method === 'GET') query = table.select(select);
  else if (method === 'POST') query = table.insert(payload);
  else if (method === 'PATCH') query = table.update(payload);
  else if (method === 'DELETE') query = table.delete();
  else throw new Error(`Unsupported Supabase operation: ${method}`);
  for (const [key, value] of params.entries()) {
    if (['select', 'limit', 'offset', 'order'].includes(key)) continue;
    if (key === 'or')
      query = query.or(
        value.startsWith('(') && value.endsWith(')') ?
          value.slice(1, -1)
        : value,
      );
    else query = applyFilter(query, key, value);
  }
  const order = params.get('order');
  if (order)
    for (const part of order.split(',')) {
      const [column, direction = 'asc'] = part.split('.');
      query = query.order(column, {
        ascending: direction.toLowerCase() !== 'desc',
      });
    }
  const limit = Number(params.get('limit'));
  const offset = Number(params.get('offset') || 0);
  if (Number.isFinite(limit) && limit > 0) {
    if (offset > 0) query = query.range(offset, offset + limit - 1);
    else query = query.limit(limit);
  }
  if (method !== 'GET' && prefer.includes('return=representation'))
    query = query.select('*');
  const { data, error } = await query;
  if (error) throw new Error(`Supabase request failed: ${error.message}`);
  return data as T;
}

export async function supabasePasswordLogin(email: string, password: string) {
  const { data, error } = await getPublicClient().auth.signInWithPassword({
    email,
    password,
  });
  if (error || !data.session || !data.user)
    throw new Error(error?.message || 'Invalid email or password');
  return {
    access_token: data.session.access_token,
    user: { id: data.user.id, email: data.user.email || email },
  };
}
export async function supabaseAuthUser(accessToken: string) {
  const { data, error } = await getPublicClient().auth.getUser(accessToken);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email };
}
export async function supabaseAdminCreateUser(
  email: string,
  password: string,
  name: string,
  role: 'admin' | 'staff',
  branchId?: string,
) {
  const { data, error } = await getServiceClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
    app_metadata: { role, branch_id: branchId || null },
  });
  if (error || !data.user)
    throw new Error(error?.message || 'Failed to create Supabase Auth user');
  return data.user;
}
export async function supabaseAdminUpdateUser(
  id: string,
  updates: Record<string, unknown>,
) {
  const { data, error } = await getServiceClient().auth.admin.updateUserById(
    id,
    updates,
  );
  if (error) throw new Error(error.message);
  return data.user;
}
export async function supabaseAdminDeleteUser(id: string) {
  const { error } = await getServiceClient().auth.admin.deleteUser(id);
  if (error) throw new Error(error.message);
}
export async function supabaseAdminFindUser(email: string) {
  const { data, error } = await getServiceClient().auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (error) throw new Error(error.message);
  return (
    data.users.find(
      (user) => user.email?.toLowerCase() === email.toLowerCase(),
    ) || null
  );
}
export async function supabaseSendPasswordRecovery(email: string) {
  const redirectTo =
    process.env.NEXT_PUBLIC_APP_URL ?
      `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/reset-password`
    : undefined;
  const { error } = await getPublicClient().auth.resetPasswordForEmail(
    email,
    redirectTo ? { redirectTo } : undefined,
  );
  if (error) throw new Error(error.message);
}
export async function supabaseUpdatePassword(
  accessToken: string,
  password: string,
) {
  const authenticated = await supabaseAuthUser(accessToken);
  if (!authenticated)
    throw new Error('Password reset link is invalid or expired');
  const { error } = await getServiceClient().auth.admin.updateUserById(
    authenticated.id,
    { password },
  );
  if (error) throw new Error(error.message);
}

export function toProductRow(input: Record<string, any>) {
  return {
    id: input.id,
    group_id: input.groupId || null,
    branch_ids:
      input.branchIds ||
      input.branchStocks?.map((x: { branchId: string }) => x.branchId) ||
      [input.branchId].filter(Boolean),
    branch_stocks: input.branchStocks || null,
    has_out_of_stock_stock:
      input.hasOutOfStockStock ??
      input.branchStocks?.some((x: { stock: number }) => x.stock === 0) ??
      false,
    name: input.name,
    description: input.description || '',
    image_url: input.imageUrl || '',
    selling_price: input.sellingPrice,
    buying_price: input.buyingPrice,
    reorder: input.reorder || 0,
    stock: input.stock || 0,
    branch_id: input.branchId || input.branchIds?.[0],
    category: input.category || 'General',
    out_of_stock: input.outOfStock ?? Number(input.stock || 0) === 0,
    out_of_stock_at: input.outOfStockAt || null,
    created_at: input.createdAt || new Date().toISOString(),
    updated_at: input.updatedAt || new Date().toISOString(),
  };
}
export function fromProductRow(
  row: Record<string, any>,
): import('@/lib/firebase/converters').Product {
  return {
    id: row.id,
    groupId: row.group_id || undefined,
    branchIds: row.branch_ids || undefined,
    branchStocks: row.branch_stocks || undefined,
    hasOutOfStockStock: row.has_out_of_stock_stock,
    name: row.name,
    description: row.description || '',
    imageUrl: row.image_url || '',
    sellingPrice: Number(row.selling_price),
    buyingPrice: Number(row.buying_price),
    reorder: Number(row.reorder),
    stock: Number(row.stock),
    branchId: row.branch_id,
    category: row.category || 'General',
    outOfStock: row.out_of_stock,
    outOfStockAt: row.out_of_stock_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
