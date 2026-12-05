import { describe, expect, it } from "vitest";
import { allowPublicApi } from "./request-origin";

describe("allowPublicApi", () => {
  it.each([
    [
      "/api/boutique/orders",
      "POST",
      {
        scope: "boutique-orders",
        max: 12,
        windowMs: 60 * 60 * 1000,
        errorMessage: "Trop de commandes. Réessayez plus tard.",
      },
    ],
    [
      "/api/boutique/pay/status",
      "GET",
      { scope: "boutique-pay-status", max: 40, windowMs: 60 * 1000 },
    ],
    [
      "/api/boutique/pay",
      "POST",
      {
        scope: "boutique-pay",
        max: 8,
        windowMs: 60 * 60 * 1000,
        errorMessage: "Trop de paiements. Réessayez plus tard.",
      },
    ],
  ])("applies one proxy limit to %s %s", (pathname, method, expected) => {
    expect(allowPublicApi(pathname, method)).toEqual(expected);
  });

  it("leaves payment-link open throttling to its route handler", () => {
    expect(allowPublicApi("/api/boutique/pay/opened", "POST")).toBeNull();
  });
});
