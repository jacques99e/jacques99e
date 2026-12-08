import { describe, expect, it } from "vitest";
import { cinetpayCheckoutUrl, parseCinetPayCheckoutResponse } from "./cinetpay-checkout";

describe("parseCinetPayCheckoutResponse", () => {
  it("returns a validated checkout URL for a successful response", () => {
    expect(
      parseCinetPayCheckoutResponse(true, {
        code: "201",
        data: { payment_url: "https://checkout.cinetpay.com/payment/?token=abc" },
      })
    ).toEqual({
      ok: true,
      checkoutUrl: "https://checkout.cinetpay.com/payment/?token=abc",
    });
  });

  it("rejects unsuccessful or untrusted checkout URLs", () => {
    expect(
      parseCinetPayCheckoutResponse(true, {
        code: "201",
        data: { payment_url: "https://attacker.example/checkout" },
      }).ok
    ).toBe(false);
    expect(parseCinetPayCheckoutResponse(false, { code: "201" }).ok).toBe(false);
    expect(cinetpayCheckoutUrl("https://checkout.cinetpay.com/payment/?token=abc")).not.toBeNull();
    expect(cinetpayCheckoutUrl("https://evil.example/checkout")).toBeNull();
  });
});
