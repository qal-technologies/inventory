import type { Product } from '@/lib/firebase/converters';

/** Return only the requesting branch's stock data while preserving shared fields. */
export function productForBranch(product: Product, branchId: string): Product | null {
  if (Array.isArray(product.branchStocks)) {
    const source = product.branchStocks.find((entry) => entry.branchId === branchId);
    if (!source) return null;
    const stock = {
      branchId,
      stock: Number(source.stock) || 0,
      reorder: Number(source.reorder) || 0,
      outOfStock: source.outOfStock ?? Number(source.stock) === 0,
      outOfStockAt: source.outOfStockAt ?? null,
    };
    return {
      ...product,
      // Sales and all row mutations must keep using the canonical product ID.
      id: product.id,
      branchId,
      branchIds: [branchId],
      branchStocks: [stock],
      stock: stock.stock,
      reorder: stock.reorder,
      outOfStock: stock.outOfStock,
      outOfStockAt: stock.outOfStockAt,
    };
  }
  if (product.branchId && product.branchId !== branchId) return null;
  return { ...product, branchId, branchIds: [branchId] };
}

export function productBranchIds(product: Product): string[] {
  if (product.branchStocks) return product.branchStocks.map((entry) => entry.branchId);
  if (product.branchIds?.length) return product.branchIds;
  return product.branchId ? [product.branchId] : [];
}
