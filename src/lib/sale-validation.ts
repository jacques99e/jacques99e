export type SaleValidationItem = {
  product_id?: string | null;
  quantity?: number | null;
  unit_price?: number | null;
  line_total?: number | null;
  subtotal?: number | null;
};

export type SaleValidationResult =
  | { ok: true; total: number; items: SaleValidationItem[] }
  | { ok: false; error: string };

export function hasValidCheckoutProductIds(itemsValue: unknown): boolean {
  return (
    Array.isArray(itemsValue) &&
    itemsValue.every((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const productId = (item as { product_id?: unknown }).product_id;
      return typeof productId === "string" && productId.trim().length > 0;
    })
  );
}

export function validateSalePayload(
  totalValue: unknown,
  itemsValue: unknown
): SaleValidationResult {
  const total = Number(totalValue ?? 0);
  if (!Number.isFinite(total) || total <= 0) {
    return { ok: false, error: "Montant de vente invalide." };
  }

  const roundedTotal = Math.round(total);
  if (!Array.isArray(itemsValue) || !itemsValue.length) {
    return { ok: true, total: roundedTotal, items: [] };
  }

  const items = itemsValue as SaleValidationItem[];
  for (const item of items) {
    const quantity = Number(item.quantity ?? 1);
    const unitPrice = Number(item.unit_price ?? 0);
    const subtotal = Number(item.subtotal ?? item.line_total ?? 0);

    if (
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0 ||
      !Number.isFinite(subtotal) ||
      subtotal < 0
    ) {
      return { ok: false, error: "Article ou quantité invalide." };
    }
  }

  const itemsTotal = items.reduce(
    (sum, item) =>
      sum + Math.round(Number(item.subtotal ?? item.line_total ?? 0)),
    0
  );
  if (itemsTotal !== roundedTotal) {
    return { ok: false, error: "Le montant ne correspond pas aux articles." };
  }

  return { ok: true, total: roundedTotal, items };
}
