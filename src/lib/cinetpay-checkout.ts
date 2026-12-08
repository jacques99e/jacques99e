export type CinetPayCheckoutResult =
  | { ok: true; checkoutUrl: string }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export function cinetpayCheckoutUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.hostname.toLowerCase() !== "checkout.cinetpay.com"
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function parseCinetPayCheckoutResponse(
  httpOk: boolean,
  payload: unknown
): CinetPayCheckoutResult {
  if (!isRecord(payload)) {
    return { ok: false, error: "Réponse CinetPay invalide." };
  }

  const data = isRecord(payload.data) ? payload.data : {};
  const checkoutUrl = cinetpayCheckoutUrl(data.payment_url ?? payload.payment_url);
  if (httpOk && String(payload.code) === "201" && checkoutUrl) {
    return { ok: true, checkoutUrl };
  }

  const message = [payload.message, payload.description].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  return {
    ok: false,
    error: message?.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180) ||
      "CinetPay a refusé la création du paiement.",
  };
}
