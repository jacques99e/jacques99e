import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchCloudProducts: vi.fn(),
  pushProductsBatchToCloud: vi.fn(),
  collectLocalProductSnapshots: vi.fn(),
  getProducts: vi.fn(),
  isProductUuid: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: null }));
vi.mock("@/lib/product-db-map", () => ({ isProductUuid: mocks.isProductUuid }));
vi.mock("@/lib/product-cloud", () => ({
  fetchCloudProducts: mocks.fetchCloudProducts,
  pushProductsBatchToCloud: mocks.pushProductsBatchToCloud,
}));
vi.mock("@/lib/product-legacy-mirror", () => ({
  collectLocalProductSnapshots: mocks.collectLocalProductSnapshots,
}));
vi.mock("@/lib/products", () => ({ getProducts: mocks.getProducts }));

import { reconcileProductsWithCloud } from "./product-reconcile";

describe("reconcileProductsWithCloud", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { onLine: true });
    mocks.fetchCloudProducts.mockResolvedValue(null);
    mocks.pushProductsBatchToCloud.mockReset();
    mocks.collectLocalProductSnapshots.mockReturnValue([
      { id: "local-1", name: "Produit local", price: 100, stock_quantity: 2 },
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not push local products when the cloud catalog cannot be verified", async () => {
    await expect(reconcileProductsWithCloud("store-1")).resolves.toEqual({
      pushed: 0,
      errors: ["Impossible de vérifier le catalogue en ligne. Réessayez après connexion."],
    });
    expect(mocks.pushProductsBatchToCloud).not.toHaveBeenCalled();
  });
});
