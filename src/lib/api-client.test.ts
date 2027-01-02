import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { auth } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    refreshSession: vi.fn(),
    signOut: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/client", () => ({
  supabase: { auth },
}));

import { ApiTransportError, apiFetch } from "./api-client";

describe("apiFetch session recovery", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { origin: "http://localhost" } });
    auth.getSession.mockResolvedValue({
      data: { session: { access_token: "expired-token" } },
      error: null,
    });
    auth.refreshSession.mockReset();
    auth.signOut.mockReset().mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not retry a 401 when Supabase cannot refresh the session", async () => {
    auth.refreshSession.mockResolvedValue({
      data: { session: null },
      error: new Error("Refresh token expired"),
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await apiFetch("/api/products");

    expect(response.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("retries once with the refreshed access token", async () => {
    auth.refreshSession.mockResolvedValue({
      data: { session: { access_token: "fresh-token" } },
      error: null,
    });
    const authorizationHeaders: Array<string | null> = [];
    const fetchMock = vi
      .fn((_input: RequestInfo | URL, init?: RequestInit) => {
        authorizationHeaders.push(new Headers(init?.headers).get("Authorization"));
        return Promise.resolve(
          new Response(null, {
            status: authorizationHeaders.length === 1 ? 401 : 200,
          })
        );
      });
    vi.stubGlobal("fetch", fetchMock);

    const response = await apiFetch("/api/products", { method: "POST" });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authorizationHeaders).toEqual(["Bearer expired-token", "Bearer fresh-token"]);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("clears the local session when a refreshed token is still unauthorized", async () => {
    auth.refreshSession.mockResolvedValue({
      data: { session: { access_token: "fresh-token" } },
      error: null,
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(new Response(null, { status: 401 })),
    );

    const response = await apiFetch("/api/products");

    expect(response.status).toBe(401);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("marks network failures so callers can queue offline writes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(apiFetch("/api/products")).rejects.toBeInstanceOf(ApiTransportError);
  });
});
