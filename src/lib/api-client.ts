import { supabase } from "@/lib/supabase/client";

const API_TIMEOUT_MS = 45_000;

export class ApiTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiTransportError";
  }
}

function resolveApiUrl(input: string): string {
  if (input.startsWith("http://") || input.startsWith("https://")) {
    return input;
  }
  if (typeof window !== "undefined") {
    return new URL(input, window.location.origin).toString();
  }
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  return base ? `${base}${input}` : input;
}

async function readAccessToken(): Promise<string | undefined> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return undefined;
    return data.session?.access_token;
  } catch {
    return undefined;
  }
}

/** Fetch API routes with session cookies + Bearer token (SSR + legacy sessions). */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const url = resolveApiUrl(input);
  const headers = new Headers(init.headers);
  const token = await readAccessToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const run = async (): Promise<Response> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    const outerSignal = init.signal;
    if (outerSignal) {
      if (outerSignal.aborted) controller.abort();
      else outerSignal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    try {
      return await fetch(url, {
        ...init,
        signal: controller.signal,
        credentials: "include",
        headers,
      });
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        throw new ApiTransportError(
          "La requete a expire. Verifiez votre connexion internet puis reessayez."
        );
      }
      const msg = e instanceof Error ? e.message.toLowerCase() : "";
      if (msg.includes("failed to fetch") || msg.includes("network")) {
        throw new ApiTransportError(
          "Connexion impossible. Verifiez internet, desactivez un bloqueur de pub, ou reconnectez-vous."
        );
      }
      throw e;
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let response = await run();

  if (response.status === 401) {
    const { data, error } = await supabase.auth.refreshSession();
    if (!error && data.session?.access_token) {
      headers.set("Authorization", `Bearer ${data.session.access_token}`);
      response = await run();
    }
    if (response.status === 401 && typeof window !== "undefined") {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError) {
        console.error("Unable to clear an expired Supabase session.", signOutError);
      }
    }
  }

  return response;
}
