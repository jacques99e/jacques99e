import type { PaymentMode } from "@/lib/paydunya";

/** N'accepte que les pages de paiement PayDunya en HTTPS. */
export function paydunyaCheckoutUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host !== "paydunya.com" && !host.endsWith(".paydunya.com")) return null;
  return url.toString();
}

/** Texte d'erreur PayDunya, sans adresse web. */
export function paydunyaProviderMessage(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180);
  if (!text || /https?:|javascript:|data:/i.test(text)) return fallback;
  return text;
}

export function paydunyaTroubleshootingHint(
  mode: PaymentMode,
  providerMessage: unknown
): string {
  const message = typeof providerMessage === "string" ? providerMessage.toLowerCase() : "";
  const accountBlocked =
    (message.includes("blocked") && (message.includes("account") || message.includes("merchant"))) ||
    (message.includes("bloqu") && (message.includes("compte") || message.includes("marchand")));

  if (accountBlocked) {
    return "PayDunya indique que le compte marchand est bloqué. Seul PayDunya peut le débloquer : contactez son support ou vérifiez le statut dans votre tableau de bord. Changer les clés TEST ne résoudra pas ce blocage.";
  }

  const environment = mode === "live" ? "PRODUCTION (LIVE)" : "TEST";
  return `Vérifiez que les 3 clés PayDunya (${environment} : Master, Private, Token) correspondent au mode affiché. N'utilisez pas les clés TEST en production ni inversement.`;
}
