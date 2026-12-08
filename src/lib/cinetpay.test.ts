import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmCinetPayPayment } from "./cinetpay";

describe("confirmCinetPayPayment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("only confirms provider-verified successful payments", async () => {
    vi.stubEnv("PAYMENT_API_KEY", "test-api-key");
    vi.stubEnv("CINETPAY_SITE_ID", "test-site-id");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ code: "00", data: { status: "ACCEPTED" } }),
          { status: 200 }
        )
      )
    );

    await expect(confirmCinetPayPayment("tx-123")).resolves.toBe(true);
  });

  it("does not confirm a pending or unsuccessful provider result", async () => {
    vi.stubEnv("PAYMENT_API_KEY", "test-api-key");
    vi.stubEnv("CINETPAY_SITE_ID", "test-site-id");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ code: "00", data: { status: "PENDING" } }),
          { status: 200 }
        )
      )
    );

    await expect(confirmCinetPayPayment("tx-123")).resolves.toBe(false);
  });
});
