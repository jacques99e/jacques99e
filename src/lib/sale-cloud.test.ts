import { describe, expect, it, vi } from "vitest";
import { applySaleStockOnce } from "./sale-cloud";

describe("applySaleStockOnce", () => {
  it("sends the sale id to the idempotent database function", async () => {
    const rpc = vi.fn(async () => ({ data: true, error: null }));

    await expect(applySaleStockOnce({ rpc }, "sale-1")).resolves.toEqual({
      applied: true,
    });
    expect(rpc).toHaveBeenCalledWith("apply_sale_stock_once", { p_sale_id: "sale-1" });
  });

  it("returns an error when the database function fails", async () => {
    const rpc = vi.fn(async () => ({
      data: null,
      error: { code: "XX000", message: "rpc unavailable" },
    }));

    await expect(applySaleStockOnce({ rpc }, "sale-1")).resolves.toEqual({
      error: "rpc unavailable (XX000)",
    });
  });
});
