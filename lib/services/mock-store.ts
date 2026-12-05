import type { Product, Sale, Branch } from '@/lib/firebase/converters';
import { MOCK_PRODUCTS } from './mock_products';
import { MOCK_SALES } from './mock_sales';
import { siteConfig } from '@/lib/site-config';

const KEY = 'inventory-template-mock-v2';
const LEGACY_KEYS = ['inventory-template-mock-v1'];
const MOCK_SESSION_KEY = 'inventory-template-mock-session';
type MockUser = {
  uid: string;
  email: string;
  name: string;
  role: 'admin' | 'staff' | 'developer';
  access: string;
  branchId?: string;
  password: string;
};
export type MockNotification = {
  id: string;
  type: 'warning' | 'danger' | 'success' | 'info';
  title: string;
  message: string;
  branchId?: string;
  read: boolean;
  createdAt: string;
};
type MockState = {
  version?: number;
  products: Product[];
  sales: Sale[];
  branches: Branch[];
  users: MockUser[];
  notifications: MockNotification[];
};
const defaultState = (): MockState => ({
  version: 2,
  products: structuredClone(MOCK_PRODUCTS),
  sales: structuredClone(MOCK_SALES),
  branches: [
    {
      id: 'calabar',
      name: 'Calabar',
      address: '',
      paymentAccount: '',
      paymentBank: '',
      paymentAccountName: '',
      keyHash: '',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'uyo',
      name: 'Uyo',
      address: '',
      paymentAccount: '',
      paymentBank: '',
      paymentAccountName: '',
      keyHash: '',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'ikeja', name: 'Ikeja', address: 'Demo branch', paymentAccount: '0012345678',
      paymentBank: 'Demo Bank', paymentAccountName: 'Skincare Bestie', keyHash: '', createdAt: new Date().toISOString(),
    },
  ],
  users: [
    {
      uid: 'mock-admin',
      email: 'admin@demo.local',
      name: 'Demo Admin',
      role: 'admin',
      access: 'admin-all',
      password: 'demo',
    },
    {
      uid: 'mock-staff',
      email: 'staff@demo.local',
      name: 'Demo Staff',
      role: 'staff',
      access: 'staff-all',
      branchId: 'calabar',
      password: 'demo',
    },
    {
      uid: 'mock-developer',
      email: 'developer@demo.local',
      name: 'Demo Developer',
      role: 'developer',
      access: 'admin-all',
      password: 'demo',
    },
  ],
  notifications: [],
});

const canUse = () =>
  typeof window !== 'undefined' && window.localStorage !== undefined;

export const isMockClient = (enabled: boolean) => enabled && canUse();

export function readMockState(): MockState {
  if (!canUse()) return defaultState();
  try {
    const raw = localStorage.getItem(KEY) || LEGACY_KEYS.map(key=>localStorage.getItem(key)||sessionStorage.getItem(key)).find(Boolean) || null;
    if (!raw) {
      const initial = defaultState();
      localStorage.setItem(KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<MockState>;
    const defaults = defaultState();
    const shouldSeedExamples = (parsed.version || 0) < 2;
    const state: MockState = {
      ...defaults,
      ...parsed,
      version: 2,
      products: shouldSeedExamples ? [...defaults.products.filter(row=>!(parsed.products||[]).some(old=>old.id===row.id)), ...(parsed.products||[])] : parsed.products || defaults.products,
      sales: shouldSeedExamples ? [...defaults.sales.filter(row=>!(parsed.sales||[]).some(old=>old.id===row.id)), ...(parsed.sales||[])] : parsed.sales || defaults.sales,
      branches: parsed.branches || defaults.branches,
      users: parsed.users || defaults.users,
      notifications: parsed.notifications || defaults.notifications,
    };
    localStorage.setItem(KEY, JSON.stringify(state));
    for (const legacyKey of LEGACY_KEYS) { localStorage.removeItem(legacyKey); sessionStorage.removeItem(legacyKey); }
    return state;
  } catch {
    return defaultState();
  }
}

export function writeMockState(state: MockState) {
  if (!canUse()) return;
  const bounded = {
    ...state,
    version: 2,
    products: state.products.slice(0, 2000),
    sales: state.sales.slice(0, 2000),
    branches: state.branches.slice(0, 8),
    users: state.users.slice(0, 1000),
    notifications: state.notifications.slice(0, 500),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(bounded));
  } catch {
    // Keep the newest showcase and operational data when storage is near quota.
    localStorage.setItem(KEY, JSON.stringify({ ...bounded, sales: bounded.sales.slice(0, 500), notifications: bounded.notifications.slice(0, 100) }));
  }
}

export function clearMockState() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(KEY);
  for (const key of LEGACY_KEYS) { localStorage.removeItem(key); sessionStorage.removeItem(key); }
}
export function markMockSession(uid: string) {
  if (canUse()) localStorage.setItem(MOCK_SESSION_KEY, uid);
}
export function clearMockSession() {
  if (typeof window !== 'undefined') localStorage.removeItem(MOCK_SESSION_KEY);
}

export function mockBranches() {
  return readMockState().branches;
}

export function mockProducts(branchId?: string) {
  const all = readMockState().products;
  return branchId ? all.flatMap((p) => {
    const stock = p.branchStocks?.find((entry) => entry.branchId === branchId);
    return stock ? [{ ...p, branchId, stock: stock.stock, reorder: stock.reorder }]
      : p.branchId === branchId ? [p] : [];
  }) : all;
}

export function mockProduct(id: string) {
  const products = readMockState().products;
  const product = products.find((p) => p.id === id);
  if (!product) return null;
  if (product.branchStocks?.length) return product;
  const groupId = product.groupId || product.id;
  const group = products.filter((p) => p.groupId === groupId || p.id === id);
  return {
    ...product,
    groupId,
    branchStocks: group.map((p) => ({
      branchId: p.branchId,
      stock: p.stock,
      reorder: p.reorder,
    })),
  };
}
export function mockUpdateProduct(id: string, updates: Partial<Product>) {
  const state = readMockState();
  const product = state.products.find((p) => p.id === id);
  if (!product) throw new Error('Product not found');
  Object.assign(product, updates, { updatedAt: new Date().toISOString() });
  const extended = product as Product & {
    outOfStock?: boolean;
    outOfStockAt?: string | null;
  };
  extended.outOfStock = product.stock === 0;
  extended.outOfStockAt =
    product.stock === 0 ?
      extended.outOfStockAt || new Date().toISOString()
    : null;
  writeMockState(state);
  return product;
}
export function mockUpdateProductGroup(
  id: string,
  updates: Partial<Product>,
  stocks: Array<{ branchId: string; stock: number; reorder: number }>,
) {
  if (
    !stocks.length ||
    stocks.length > 8 ||
    stocks.some(
      (row) =>
        !Number.isSafeInteger(row.stock) ||
        row.stock < 0 ||
        !Number.isSafeInteger(row.reorder) ||
        row.reorder < 0 ||
        row.reorder > row.stock,
    )
  )
    throw new Error(
      'Each selected branch needs valid stock and restock values',
    );
  if (new Set(stocks.map((row) => row.branchId)).size !== stocks.length)
    throw new Error('Each branch may be selected only once');
  const state = readMockState();
  const source = state.products.find((row) => row.id === id);
  if (!source) throw new Error('Product not found');
  const groupId = source.groupId || source.id;
  const group = state.products.filter(
    (row) => row.groupId === groupId || row.id === id,
  );
  const now = new Date().toISOString();
  const oldStocks = group.flatMap(row => row.branchStocks || (row.branchId ? [{branchId:row.branchId,stock:row.stock,reorder:row.reorder}] : []));
  const oldByBranch = new Map(oldStocks.map(row=>[row.branchId,row]));
  const branchStocks = stocks.map(stock=>{
    const old=oldByBranch.get(stock.branchId);
    return { ...old, ...stock, outOfStock:stock.stock===0, outOfStockAt:stock.stock===0?(old?.outOfStockAt||now):null };
  });
  const canonical: Product = {
    ...source, ...updates, groupId, id:source.id,
    branchId:branchStocks[0].branchId,
    stock:branchStocks[0].stock,reorder:branchStocks[0].reorder,
    branchStocks,updatedAt:now,
  };
  state.products = state.products.filter(row=>!group.some(old=>old.id===row.id));
  state.products.unshift(canonical);
  writeMockState(state);
  return [canonical];
}
export function mockDeleteProduct(id: string, branchId?: string) {
  const state = readMockState();
  const count = state.products.length;
  const product=state.products.find(p=>p.id===id);
  if (product?.branchStocks?.length && branchId) {
    product.branchStocks=product.branchStocks.filter(stock=>stock.branchId!==branchId);
    if (!product.branchStocks.length) state.products=state.products.filter(p=>p.id!==id);
    else if (product.branchId===branchId) {
      product.branchId=product.branchStocks[0].branchId;
      product.stock=product.branchStocks[0].stock;
      product.reorder=product.branchStocks[0].reorder;
    }
  } else state.products = state.products.filter((p) => p.id !== id);
  writeMockState(state);
  return count !== state.products.length;
}
export function mockSales(branchId?: string, month?: string) {
  return readMockState().sales.filter(
    (s) =>
      (!branchId || s.branchId === branchId) &&
      (!month || s.createdAt.startsWith(month)),
  );
}
export function mockRefundSale(id:string,reason:string){const state=readMockState();const sale=state.sales.find(item=>item.id===id);if(!sale||sale.status!=='completed')throw new Error('Sale is not refundable');for(const item of sale.items){const product=state.products.find(row=>row.id===item.productId);if(!product)continue;const stock=product.branchStocks?.find(entry=>entry.branchId===sale.branchId);if(stock){stock.stock+=item.qty;stock.outOfStock=false;stock.outOfStockAt=null;if(product.branchId===sale.branchId)product.stock=stock.stock;}else if(product.branchId===sale.branchId)product.stock+=item.qty;}Object.assign(sale,{status:'refunded',refundReason:reason,refundedAt:new Date().toISOString()});writeMockState(state);return sale;}
export function mockAuthenticate(email: string, password: string) {
  return (
    readMockState().users.find(
      (u) =>
        u.email.toLowerCase() === email.trim().toLowerCase() &&
        u.password === password,
    ) || null
  );
}
export function mockUserById(uid: string) {
  return readMockState().users.find((u) => u.uid === uid) || null;
}
export function mockUsers(excludeUid?: string) {
  return readMockState()
    .users.filter((u) => u.role !== 'developer' && u.uid !== excludeUid)
    .map(({ password, ...u }) => ({ ...u, active: true }));
}
export function mockUpdateUser(uid: string, updates: Partial<MockUser>) {
  const state = readMockState();
  const row = state.users.find((u) => u.uid === uid);
  if (!row || row.role === 'developer') throw new Error('Account is protected');
  Object.assign(row, updates);
  writeMockState(state);
}
export function mockDeleteUser(uid: string, currentUid: string) {
  if (uid === currentUid) throw new Error('You cannot delete your own account');
  const state = readMockState();
  const row = state.users.find((u) => u.uid === uid);
  if (!row || row.role === 'developer') throw new Error('Account is protected');
  state.users = state.users.filter((u) => u.uid !== uid);
  writeMockState(state);
}
export function mockAddUser(user: Omit<MockUser, 'uid'>) {
  const state = readMockState();
  if (
    state.users.some((u) => u.email.toLowerCase() === user.email.toLowerCase())
  )
    throw new Error('An account with this email already exists');
  if (user.role === 'developer')
    throw new Error('Developer access is reserved');
  const created = { ...user, uid: `mock-user-${crypto.randomUUID()}` };
  state.users.push(created);
  writeMockState(state);
  return created;
}
export function mockSaveBranch(
  branch: Partial<Branch> & { name: string; key?: string },
) {
  const state = readMockState();
  const id = branch.id || `mock-branch-${crypto.randomUUID()}`;
  const previous = state.branches.find((b) => b.id === id);
  const next = {
    id,
    name: branch.name.trim(),
    address: branch.address || '',
    paymentBank: branch.paymentBank || '',
    paymentAccountName: branch.paymentAccountName || '',
    paymentAccount: branch.paymentAccount || '',
    keyHash: previous?.keyHash || '',
    createdAt: previous?.createdAt || new Date().toISOString(),
    isActive: branch.isActive ?? previous?.isActive ?? true,
  } as Branch;
  if (previous) Object.assign(previous, next);
  else state.branches.push(next);
  writeMockState(state);
  return next;
}
export function mockWorkers(branchId: string) {
  return readMockState().branches.find((branch) => branch.id === branchId)?.workers || [];
}
export function mockSaveWorkers(
  branchId: string,
  workers: Array<{
    id?: string; name: string; active?: boolean; passKey?: string;
    position?: string; phone?: string; email?: string; address?: string;
    imageUrl?: string;
  }>,
) {
  const state = readMockState();
  const branch = state.branches.find((item) => item.id === branchId);
  if (!branch) throw new Error('Branch not found');
  branch.workers = workers.map((worker) => {
    const old = branch.workers?.find((item) => item.id === worker.id);
    if (!worker.name.trim() || (!worker.passKey && !old?.passKey))
      throw new Error('Name and passkey are required');
    return {
      id: old?.id || `mock-worker-${crypto.randomUUID()}`,
      name: worker.name.trim(),
      active: worker.active !== false,
      passKey: worker.passKey || old!.passKey,
      position: worker.position || 'salesperson',
      phone: worker.phone || '',
      email: worker.email || '',
      address: worker.address || '',
      imageUrl: worker.imageUrl || '',
      salesCount: old?.salesCount || 0,
      monthlySales: old?.monthlySales || {},
      createdAt: old?.createdAt || new Date().toISOString(),
    };
  });
  writeMockState(state);
  return branch.workers;
}
export function mockVerifyWorker(branchId:string,workerId:string,passKey:string){const state=readMockState();const branch=state.branches.find(item=>item.id===branchId) as (Branch & {workers?:Array<{id:string;name:string;active:boolean;passKey?:string}>})|undefined;const worker=branch?.workers?.find(item=>item.id===workerId&&item.active&&item.passKey===passKey);if(!worker)throw new Error('Invalid worker or passkey');localStorage.setItem('inventory.mock.worker',JSON.stringify({branchId,id:worker.id,name:worker.name}));return worker;}
export function mockDeleteBranch(id: string) {
  const state = readMockState();
  const before = state.products.length;
  const beforeSales = state.sales.length;
  state.branches = state.branches.filter((b) => b.id !== id);
  state.products = state.products.flatMap((p) => {
    if (p.branchStocks?.length) {
      p.branchStocks=p.branchStocks.filter(stock=>stock.branchId!==id);
      if(!p.branchStocks.length)return [];
      p.branchIds=p.branchStocks.map(stock=>stock.branchId);
      if(p.branchId===id){p.branchId=p.branchStocks[0].branchId;p.stock=p.branchStocks[0].stock;p.reorder=p.branchStocks[0].reorder;}
      return [p];
    }
    return p.branchId===id?[]:[p];
  });
  state.sales = state.sales.filter((s) => s.branchId !== id);
  writeMockState(state);
  return {
    deletedProducts: before - state.products.length,
    deletedSales: beforeSales - state.sales.length,
  };
}
export function mockNotifications() {
  return readMockState().notifications;
}
export function mockSetNotificationRead(id: string) {
  const state = readMockState();
  const row = state.notifications.find((n) => n.id === id);
  if (row) row.read = true;
  writeMockState(state);
}
export function mockDeleteNotification(id: string) {
  const state = readMockState();
  state.notifications = state.notifications.filter((n) => n.id !== id);
  writeMockState(state);
}
export function mockCleanup(mode: 'sales' | 'out-of-stock', months: number) {
  const state = readMockState();
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  if (mode === 'sales') {
    const before = state.sales.length;
    state.sales = state.sales.filter((s) => new Date(s.createdAt) >= cutoff);
    writeMockState(state);
    return { deleted: before - state.sales.length, hasMore: false };
  }
  const before = state.products.length;
  state.products = state.products.flatMap((p) => {
    if(p.branchStocks?.length){
      p.branchStocks=p.branchStocks.filter(stock=>!(stock.outOfStock===true&&stock.stock===0&&stock.outOfStockAt&&new Date(stock.outOfStockAt)<cutoff));
      if(!p.branchStocks.length)return [];
      p.branchIds=p.branchStocks.map(stock=>stock.branchId);
      if(p.branchId&&!p.branchIds.includes(p.branchId)){p.branchId=p.branchStocks[0].branchId;p.stock=p.branchStocks[0].stock;p.reorder=p.branchStocks[0].reorder;}
      return [p];
    }
    const x = p as Product & {
      outOfStock?: boolean;
      outOfStockAt?: string | null;
    };
      return !(
      x.outOfStock === true &&
      p.stock === 0 &&
      x.outOfStockAt &&
      new Date(x.outOfStockAt) < cutoff
    ) ? [p] : [];
  });
  writeMockState(state);
  return { deleted: before - state.products.length, hasMore: false };
}
export function mockAddProducts(
  base: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'branchId' | 'stock'>,
  stocks: Array<{ branchId: string; stock: number }>,
) {
  const reorder = Number(base.reorder) || 0;
  if (
    stocks.some(
      (entry) =>
        !Number.isSafeInteger(entry.stock) ||
        entry.stock < 0 ||
        reorder > entry.stock,
    )
  )
    throw new Error('Restock point cannot be greater than branch stock');
  const state = readMockState();
  const now = new Date().toISOString();
  const branchStocks = stocks.map((entry) => ({
    branchId: entry.branchId,
    stock: entry.stock,
    reorder,
    outOfStock: entry.stock === 0,
    outOfStockAt: entry.stock === 0 ? now : null,
  }));
  const created = [{
    ...base,
    id: `mock-${crypto.randomUUID()}`,
    branchId: branchStocks[0]?.branchId || '',
    stock: branchStocks[0]?.stock || 0,
    reorder,
    branchStocks,
    createdAt: now,
    updatedAt: now,
  } as Product];
  state.products.unshift(...created);
  writeMockState(state);
  return created;
}
export function mockCreateSale(input: {
  items: Array<{ productId: string; qty: number }>;
  branchId: string;
  branchName?: string;
  discount?: number;
  discountType?: 'flat' | 'percent';
  staffId?: string;
  staffName?: string;
  workerId?: string;
  workerName?: string;
}) {
  const state = readMockState();
  if (siteConfig.branding.hasWorkers) {
    let activeWorker: { branchId: string; id: string; name: string } | null = null;
    try { activeWorker = JSON.parse(localStorage.getItem('inventory.mock.worker') || 'null'); } catch {}
    if (!activeWorker || activeWorker.branchId !== input.branchId)
      throw new Error('Select a worker before processing a sale');
    const branchWorker = state.branches.find((branch) => branch.id === input.branchId)?.workers?.find(
      (worker) => worker.id === activeWorker?.id && worker.active !== false,
    );
    if (!branchWorker) throw new Error('Your worker profile is paused or removed. Select an active worker before accepting payment.');
    input.workerId = branchWorker.id;
    input.workerName = branchWorker.name;
  }
  const merged = new Map<string, number>();
  input.items.forEach((i) =>
    merged.set(i.productId, (merged.get(i.productId) || 0) + i.qty),
  );
  const products = [...merged].map(([id, qty]) => {
    const product = state.products.find((p) => p.id === id);
    const branchStock = product?.branchStocks?.find((s) => s.branchId === input.branchId);
    const available = branchStock?.stock ?? (product?.branchId === input.branchId ? product.stock : -1);
    if (!product || available < qty)
      throw new Error(`Insufficient stock for ${product?.name || 'product'}`);
    return { product, qty, branchStock };
  });
  const subtotal = products.reduce(
    (sum, x) => sum + x.product.sellingPrice * x.qty,
    0,
  );
  const discount =
    input.discountType === 'percent' ?
      Math.min((subtotal * (input.discount || 0)) / 100, subtotal)
    : Math.min(input.discount || 0, subtotal);
  const items = products.map(({ product, qty, branchStock }) => {
    if (branchStock) {
      branchStock.stock -= qty;
      branchStock.outOfStock = branchStock.stock === 0;
      branchStock.outOfStockAt = branchStock.stock === 0 ? new Date().toISOString() : null;
      if (product.branchId === input.branchId) product.stock = branchStock.stock;
    } else product.stock -= qty;
    product.updatedAt = new Date().toISOString();
    (
      product as Product & {
        outOfStock?: boolean;
        outOfStockAt?: string | null;
      }
    ).outOfStock = (branchStock?.stock ?? product.stock) === 0;
    (product as Product & { outOfStockAt?: string | null }).outOfStockAt =
      (branchStock?.stock ?? product.stock) === 0 ? new Date().toISOString() : null;
    return {
      productId: product.id,
      name: product.name,
      qty,
      sellingPrice: product.sellingPrice,
      buyingPrice: product.buyingPrice,
      itemProfit: (product.sellingPrice - product.buyingPrice) * qty,
    };
  });
  const profit = items.reduce((sum, i) => sum + i.itemProfit, 0) - discount;
  const now = new Date().toISOString();
  const sale = {
    id: `mock-sale-${crypto.randomUUID()}`,
    branchId: input.branchId,
    branchName: input.branchName || '',
    staffId: input.staffId || 'mock-staff',
    staffName: input.staffName || 'Demo Staff',
    workerId: input.workerId,
    worker: input.workerName,
    items,
    subtotal,
    discount,
    total: subtotal - discount,
    profit,
    profitMargin:
      subtotal === discount ? 0 : (
        Math.round((profit / (subtotal - discount)) * 10000) / 100
      ),
    status: 'completed',
    createdAt: now,
  } as Sale;
  state.sales.unshift(sale);
  if (sale.workerId) {
    const branch = state.branches.find((item) => item.id === input.branchId);
    const worker = branch?.workers?.find((item) => item.id === sale.workerId);
    if (worker) {
      const month = now.slice(0, 7);
      worker.salesCount = (worker.salesCount || 0) + 1;
      worker.monthlySales = worker.monthlySales || {};
      worker.monthlySales[month] = (worker.monthlySales[month] || 0) + 1;
    }
  }
  writeMockState(state);
  return sale;
}
