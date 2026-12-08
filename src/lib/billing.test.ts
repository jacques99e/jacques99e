import { describe, expect, it } from "vitest";
import { normalizeBillingStatus, todayISO } from "./billing";

describe("normalizeBillingStatus", () => {
  it("keeps the free starter plan active after its legacy trial period", () => {
    const subscription = {
      store_id: "store-1",
      plan: "starter" as const,
      status: "trial" as const,
      trial_start: "2020-01-01",
      trial_days: 14,
      current_period_end: null,
    };

    expect(normalizeBillingStatus(subscription)).toBe("active");
  });

  it("still expires paid plans when their paid period has ended", () => {
    const subscription = {
      store_id: "store-1",
      plan: "pro" as const,
      status: "active" as const,
      trial_start: todayISO(),
      trial_days: 14,
      current_period_end: "2020-01-01",
    };

    expect(normalizeBillingStatus(subscription)).toBe("expired");
  });
});
