import { describe, expect, it } from "vitest";
import { hasValidCheckoutProductIds, validateSalePayload } from "./sale-validation";

describe("hasValidCheckoutProductIds", () => {
  it("rejects missing or malformed product IDs before checkout", () => {
    expect(hasValidCheckoutProductIds([{ quantity: 1 }])).toBe(false);
    expect(hasValidCheckoutProductIds([{ product_id: null }])).toBe(false);
    expect(hasValidCheckoutProductIds([{ product_id: "" }])).toBe(false);
    expect(hasValidCheckoutProductIds([null])).toBe(false);
  });

  it("accepts non-empty cloud and local product IDs", () => {
    expect(
      hasValidCheckoutProductIds([
        { product_id: "c0a80123-0000-4000-8000-000000000001" },
        { product_id: "local-product-id" },
      ])
    ).toBe(true);
  });
});

describe("validateSalePayload", () => {
  it("accepts a consistent sale", () => {
    expect(
      validateSalePayload(2500, [
        { product_id: "p1", quantity: 2, unit_price: 1250, line_total: 2500 },
      ])
    ).toEqual({
      ok: true,
      total: 2500,
      items: [
        { product_id: "p1", quantity: 2, unit_price: 1250, line_total: 2500 },
      ],
    });
  });

  it("rejects a zero or negative total", () => {
    expect(validateSalePayload(0, []).ok).toBe(false);
    expect(validateSalePayload(-100, []).ok).toBe(false);
  });

  it("rejects invalid quantities", () => {
    expect(
      validateSalePayload(1000, [
        { product_id: "p1", quantity: 0, unit_price: 1000, line_total: 1000 },
      ])
    ).toEqual({
      ok: false,
      error: "Article ou quantité invalide.",
    });
  });

  it("rejects mismatched totals", () => {
    expect(
      validateSalePayload(2000, [
        { product_id: "p1", quantity: 1, unit_price: 1000, line_total: 1000 },
      ])
    ).toEqual({
      ok: false,
      error: "Le montant ne correspond pas aux articles.",
    });
  });
});
