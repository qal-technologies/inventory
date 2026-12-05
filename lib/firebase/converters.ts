import type {
  FirestoreDataConverter,
  DocumentData,
  QueryDocumentSnapshot,
} from 'firebase/firestore';

// ─── Types ─────────────────────────────────────────────────────────────────────

export interface AWorker {
  id: string;
  name: string;
  passHash?: string;
  /** Legacy mock-only field; never sent to clients in live mode. */
  passKey?: string;
  position?: string;
  active?: boolean;
  phone?: string;
  email?: string;
  address?: string;
  imageUrl?: string;
  salesCount?: number;
  monthlySales?: Record<string, number>;
  createdAt?: string;
}
export interface Branch {
  id: string;
  name: string;
  address: string;
  paymentAccount: string;
  paymentBank: string;
  paymentAccountName: string;
  keyHash: string;
  createdAt: string;
  isActive?: boolean;
  workers?: AWorker[];
}

export interface Product {
  id: string;
  groupId?: string;
  branchIds?: string[];
  branchStocks?: Array<{
    branchId: string;
    stock: number;
    reorder: number;
    outOfStock?: boolean;
    outOfStockAt?: string | null;
  }>;
  name: string;
  description?: string;
  imageUrl: string;
  sellingPrice: number;
  buyingPrice: number;
  reorder: number;
  stock: number;
  branchId?: string;
  category?: string;
  outOfStock?: boolean;
  outOfStockAt?: string | null;
  hasOutOfStockStock?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaleItem {
  productId: string;
  name: string;
  qty: number;
  sellingPrice: number;
  buyingPrice: number;
  itemProfit: number;
}

export interface Sale {
  id: string;
  branchId: string;
  branchName: string;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  total: number;
  profit: number;
  profitMargin: number; // percent
  status: 'completed' | 'refunded';
  workerId?: string | null;
  worker?: string;
  refundReason?: string;
  refundedAt?: string;
  refundedBy?: string;
  refundedByName?: string;
  createdAt: string;
}

// ─── Firestore Converters ──────────────────────────────────────────────────────

function makeConverter<T extends { id: string }>(): FirestoreDataConverter<T> {
  return {
    toFirestore(data: T): DocumentData {
      const { id, ...rest } = data;
      void id;
      return rest;
    },
    fromFirestore(snap: QueryDocumentSnapshot): T {
      return { id: snap.id, ...snap.data() } as T;
    },
  };
}

export const branchConverter = makeConverter<Branch>();
export const productConverter = makeConverter<Product>();
export const saleConverter = makeConverter<Sale>();
