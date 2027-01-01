import type { Product } from "../types";

export function mergeCloudProductsPreservingPending(
  cloudProducts: Product[],
  pendingProducts: Product[]
): Product[] {
  const merged = new Map<string, Product>();
  for (const product of cloudProducts) {
    merged.set(product.id, { ...product, _pendingSync: false });
  }
  for (const product of pendingProducts) merged.set(product.id, product);
  return [...merged.values()];
}
