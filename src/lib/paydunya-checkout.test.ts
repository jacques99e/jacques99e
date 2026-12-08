import { describe, expect, it } from "vitest";
import { paydunyaTroubleshootingHint } from "./paydunya-checkout";

describe("paydunyaTroubleshootingHint", () => {
  it("directs blocked merchant accounts to PayDunya support", () => {
    expect(
      paydunyaTroubleshootingHint("live", "This account has been blocked. Please contact PayDunya support.")
    ).toContain("Seul PayDunya peut le débloquer");
  });

  it("names the configured key environment for other provider errors", () => {
    expect(paydunyaTroubleshootingHint("live", "Invalid key")).toContain("PRODUCTION (LIVE)");
    expect(paydunyaTroubleshootingHint("test", "Invalid key")).toContain("TEST");
  });
});
