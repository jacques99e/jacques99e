import { describe, expect, it } from "vitest";
import { mergeCloudProductsPreservingPending } from "./product-cloud-merge";
import type { Product } from "../types";

const product = (overrides: Partial<Product>): Product => ({
  id: "product-1",
  store_id: "store-1",
  name: "Produit",
  description: null,
  price: 100,
  stock_quantity: 3,
  barcode: null,
  image_url: null,
  is_active: true,
  ...overrides,
});

describe("mergeCloudProductsPreservingPending", () => {
  it("keeps local unsynced products and local edits over stale cloud rows", () => {
    const pendingCreate = product({ id: "local-1", _pendingSync: true, name: "Nouveau" });
    const pendingEdit = product({ _pendingSync: true, name: "Nom hors ligne" });
    const cloudEdit = product({ name: "Ancien nom", _pendingSync: false });
    const cloudOnly = product({ id: "product-2", name: "Cloud" });

    expect(
      mergeCloudProductsPreservingPending([cloudEdit, cloudOnly], [pendingCreate, pendingEdit])
    ).toEqual([
      pendingEdit,
      { ...cloudOnly, _pendingSync: false },
      pendingCreate,
    ]);
  });

  it("marks cloud-only products as synchronized", () => {
    expect(
      mergeCloudProductsPreservingPending(
        [product({ _pendingSync: true })],
        []
      )[0]._pendingSync
    ).toBe(false);
  });
});
