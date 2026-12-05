import type { Product } from '@/lib/firebase/converters';

export type BranchStock = { branchId: string; stock: number; reorder: number; outOfStock?: boolean; outOfStockAt?: string | null };
export type GroupedProduct = Product & {
  branchIds: string[];
  branchStocks: BranchStock[];
};

/** Groups only products that share an explicit group id; unrelated same-name
 * products remain separate. Stock stays branch-specific in branchStocks. */
export function groupProducts(products: Product[]): GroupedProduct[] {
  const groups = new Map<string, GroupedProduct>();
  for (const product of products) {
    if (product.branchStocks?.length) {
      const branchStocks = product.branchStocks.map((entry) => ({
        branchId: entry.branchId,
        stock: Number(entry.stock) || 0, reorder: Number(entry.reorder) || 0,
        outOfStock: entry.outOfStock, outOfStockAt: entry.outOfStockAt,
      }));
      const key = product.id;
      groups.set(key, {
        ...product, groupId: key,
        branchIds: branchStocks.map(entry=>entry.branchId), branchStocks,
        stock: branchStocks.reduce((sum,entry)=>sum+entry.stock,0),
        reorder: branchStocks.reduce((sum,entry)=>sum+entry.reorder,0),
      });
      continue;
    }
    if (!product.branchId) continue;
    const key = product.groupId || product.id;
    const current = groups.get(key);
    const stock = {
      branchId: product.branchId,
      stock: Number(product.stock) || 0,
      reorder: Number(product.reorder) || 0,
    };
    if (!current) {
      groups.set(key, {
        ...product,
        groupId: key,
        stock: stock.stock,
        reorder: stock.reorder,
        branchIds: [product.branchId],
        branchStocks: [stock],
      });
      continue;
    }
    current.stock += stock.stock;
    current.reorder += stock.reorder;
    if (!current.branchIds.includes(product.branchId)) current.branchIds.push(product.branchId);
    current.branchStocks.push(stock);
  }
  return [...groups.values()];
}
