import { describe, expect, it } from "vitest";
import { aggregateLaunchMetrics } from "./launch-metrics.mjs";

const now = new Date("2027-01-01T12:00:00.000Z");

describe("aggregateLaunchMetrics", () => {
  it("reports the commerce funnel by country without counting test stores", () => {
    const metrics = aggregateLaunchMetrics(
      {
        stores: [
          { id: "tg-1", slug: "shop-tg", country_code: "TG", created_at: "2026-12-20T00:00:00Z" },
          { id: "bj-1", slug: "shop-bj", country_code: "BJ", created_at: "2026-12-30T00:00:00Z" },
          { id: "unknown-1", slug: "shop-unknown", country_code: null, created_at: "2026-12-30T00:00:00Z" },
          { id: "test-1", slug: "boutique-test-roles-wazo", country_code: "TG", created_at: "2026-12-30T00:00:00Z" },
        ],
        products: [
          { store_id: "tg-1", created_at: "2026-12-20T01:00:00Z" },
          { store_id: "bj-1", created_at: "2026-12-30T01:00:00Z" },
          { store_id: "test-1", created_at: "2026-12-30T01:00:00Z" },
        ],
        sales: [
          { store_id: "tg-1", created_at: "2026-12-31T01:00:00Z" },
          { store_id: "unknown-1", created_at: "2026-12-31T01:00:00Z" },
          { store_id: "test-1", created_at: "2026-12-31T01:00:00Z" },
          { store_id: "bj-1", created_at: "2026-12-31T01:00:00Z", payment_status: "failed" },
        ],
        subscriptions: [
          { store_id: "tg-1", plan: "pro", status: "active" },
          { store_id: "bj-1", plan: "business", status: "pending" },
        ],
      },
      now
    );

    expect(metrics.TG.storesWithProductAndSale).toBe(1);
    expect(metrics.TG.paidStores).toBe(1);
    expect(metrics.BJ.storesWithProductAndSale).toBe(0);
    expect(metrics.unknown.storesWithSale).toBe(1);
    expect(metrics.all.stores).toBe(3);
    expect(metrics.all.products).toBe(2);
    expect(metrics.all.sales).toBe(2);
  });

  it("handles empty data and counts rolling 7-day activity", () => {
    const empty = aggregateLaunchMetrics(
      { stores: [], products: [], sales: [], subscriptions: [] },
      now
    );
    expect(empty.all).toMatchObject({
      stores: 0,
      newStores7d: 0,
      products7d: 0,
      sales7d: 0,
      storesWithProduct: 0,
    });

    const recent = aggregateLaunchMetrics(
      {
        stores: [{ id: "tg", slug: "shop", country_code: "TG", created_at: "2026-12-30T00:00:00Z" }],
        products: [{ store_id: "tg", created_at: "2026-12-31T00:00:00Z" }],
        sales: [{ store_id: "tg", created_at: "2026-12-31T00:00:00Z" }],
        subscriptions: [],
      },
      now
    );
    expect(recent.TG).toMatchObject({
      newStores7d: 1,
      products7d: 1,
      sales7d: 1,
      storesWithSale7d: 1,
    });
  });
});
