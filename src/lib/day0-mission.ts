/**
 * Mission J0 — activation commerçant :
 * 1 produit → envoyer le lien MoMo. La caisse n'est plus le goulot.
 */

export type Day0StepId = "product" | "share";

export const DAY0_DONE_KEY = "wazo_day0_mission_done";
export const DAY0_SHARE_KEY = "wazo_day0_share_done";
const PAYMENT_LINK_SHARED_AT_KEY = "wazo_payment_link_shared_at";

export const DAY0_STEPS: Array<{
  id: Day0StepId;
  title: string;
  description: string;
  href: string;
  cta: string;
}> = [
  {
    id: "product",
    title: "Ajoutez votre 1er produit",
    description: "Photo, nom et prix — 2 minutes. La photo se vend toute seule.",
    href: "/products/add",
    cta: "Ajouter un produit",
  },
  {
    id: "share",
    title: "Envoyez le lien MoMo",
    description: "Le client paie tout seul. Vous n’ouvrez rien.",
    href: "/products?share=1&first=1",
    cta: "Envoyer le lien paiement",
  },
];

export function isDay0MarkedDone(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(DAY0_DONE_KEY) === "1";
}

export function markDay0Complete(): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(DAY0_DONE_KEY, "1");
}

export function isDay0ShareDone(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(DAY0_SHARE_KEY) === "1";
}

export function markDay0ShareDone(): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(DAY0_SHARE_KEY, "1");
  if (!localStorage.getItem(PAYMENT_LINK_SHARED_AT_KEY)) {
    localStorage.setItem(PAYMENT_LINK_SHARED_AT_KEY, new Date().toISOString());
  }
}

/** Après l'envoi du lien : attendre demain, puis proposer de le renvoyer s'il n'y a pas de vente. */
export function getPaymentLinkReturnNudge(salesCount: number): "wait" | "resend" | null {
  if (typeof window === "undefined") return null;
  if (salesCount >= 1 || !isDay0ShareDone()) return null;
  const raw = localStorage.getItem(PAYMENT_LINK_SHARED_AT_KEY);
  if (!raw) return "resend";
  const sharedAt = Date.parse(raw);
  if (!Number.isFinite(sharedAt)) return "resend";
  return Date.now() - sharedAt < 86_400_000 ? "wait" : "resend";
}

export function getDay0Step(
  productsCount: number,
  salesCount: number
): Day0StepId | null {
  if (isDay0MarkedDone()) return null;
  if (productsCount >= 1 && (salesCount >= 1 || isDay0ShareDone())) return null;
  if (productsCount < 1) return "product";
  if (!isDay0ShareDone()) return "share";
  return null;
}

export function isDay0MissionComplete(
  productsCount: number,
  salesCount: number
): boolean {
  if (isDay0MarkedDone()) return true;
  return productsCount >= 1 && (salesCount >= 1 || isDay0ShareDone());
}

export function getDay0Progress(productsCount: number, salesCount: number) {
  const productDone = productsCount >= 1;
  const saleDone = salesCount >= 1;
  const shareDone = isDay0ShareDone();
  const done = [productDone, shareDone].filter(Boolean).length;
  return {
    productDone,
    saleDone,
    shareDone,
    done,
    total: 2,
    current: getDay0Step(productsCount, salesCount),
  };
}
