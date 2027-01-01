import { secretsEqual } from "./secret-compare";

export function checkPaymentCallbackSecret(
  headers: Pick<Headers, "get">,
  expectedSecret: string | null | undefined
): { provided: boolean; authenticated: boolean } {
  const providedSecret = headers.get("x-callback-secret");
  if (!providedSecret) return { provided: false, authenticated: false };

  return {
    provided: true,
    authenticated: secretsEqual(providedSecret, expectedSecret),
  };
}
