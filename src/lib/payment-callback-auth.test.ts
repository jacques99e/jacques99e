import { describe, expect, it } from "vitest";
import { checkPaymentCallbackSecret } from "./payment-callback-auth";

describe("checkPaymentCallbackSecret", () => {
  it("does not treat a missing header as authenticated", () => {
    expect(checkPaymentCallbackSecret(new Headers(), "expected")).toEqual({
      provided: false,
      authenticated: false,
    });
  });

  it("accepts the configured secret only from the callback header", () => {
    const headers = new Headers({ "x-callback-secret": "expected" });

    expect(checkPaymentCallbackSecret(headers, "expected")).toEqual({
      provided: true,
      authenticated: true,
    });
  });

  it("rejects an incorrect callback header", () => {
    const headers = new Headers({ "x-callback-secret": "wrong" });

    expect(checkPaymentCallbackSecret(headers, "expected")).toEqual({
      provided: true,
      authenticated: false,
    });
  });
});
