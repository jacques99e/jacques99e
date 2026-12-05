import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { checkStoreAccess } from "./api-auth";

function createSupabaseMock(ownerStore: unknown, membership: unknown) {
  const ownerQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: ownerStore, error: null }),
  };
  const membershipQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: membership, error: null }),
  };
  const client = {
    from: vi.fn((table: string) =>
      table === "stores" ? ownerQuery : membershipQuery
    ),
  } as unknown as SupabaseClient;

  return { client, membershipQuery };
}

describe("checkStoreAccess owner level", () => {
  it("allows the store owner", async () => {
    const { client, membershipQuery } = createSupabaseMock({ id: "store-1" }, null);

    await expect(checkStoreAccess(client, "user-1", "store-1", "owner")).resolves.toEqual({
      ok: true,
    });
    expect(membershipQuery.maybeSingle).not.toHaveBeenCalled();
  });

  it("denies a store member while preserving read access", async () => {
    const { client } = createSupabaseMock(null, { role: "manager" });

    await expect(checkStoreAccess(client, "user-2", "store-1", "owner")).resolves.toEqual({
      ok: false,
      status: 403,
      error: "Seul le proprietaire peut effectuer cette action.",
    });
    await expect(checkStoreAccess(client, "user-2", "store-1", "read")).resolves.toEqual({
      ok: true,
    });
  });
});
