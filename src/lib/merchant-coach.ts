import type { SupabaseClient } from "@supabase/supabase-js";

/** Compte qui peut ouvrir l'accompagnement des boutiques pilotes. */
export const COACH_OPERATOR_EMAIL = "jacquesnoussougan93@gmail.com";

const SKIP_SLUGS = new Set(["hbk-boutyk-237"]);
const TEST_EMAIL_SUFFIX = "@wazo.africa";
const PLACEHOLDER_PHONES = new Set(["22890000000"]);
const RECEIPT_WHATSAPP = "+228 93 92 40 40";
export const COACH_DEDUP_KEY = "coach_whatsapp";

export function isCoachOperator(email: string | null | undefined): boolean {
  return (email || "").trim().toLowerCase() === COACH_OPERATOR_EMAIL;
}

/** Numéro déjà international. Un numéro local trop court n'est pas deviné. */
export function coachPhoneDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length < 11 || digits.length > 15) return null;
  if (PLACEHOLDER_PHONES.has(digits)) return null;
  return digits;
}

export function coachMessage(storeName: string): string {
  const name = storeName.trim() || "votre boutique";
  return [
    `Bonjour ${name}, c'est Jacques de Wazo Digital.`,
    "Ouvrez https://app.wazo-digital.com",
    "Allez à la caisse, ajoutez un produit en stock, choisissez Espèces, puis validez.",
    `Appuyez sur le bouton vert « Envoyer le reçu au client » et envoyez-le au ${RECEIPT_WHATSAPP}.`,
    "Si un écran vous bloque, répondez avec la phrase que vous voyez.",
  ].join("\n");
}

export function coachWhatsAppUrl(phone: string, storeName: string): string | null {
  const digits = coachPhoneDigits(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(coachMessage(storeName))}`;
}

export interface CoachShop {
  id: string;
  name: string;
  phone: string;
  url: string;
  products: number;
  sales: number;
  sentAt: string | null;
}

export async function listCoachShops(db: SupabaseClient): Promise<CoachShop[]> {
  const [{ data: stores }, { data: products }, { data: sales }, { data: notices }, users] =
    await Promise.all([
      db.from("stores").select("id, name, slug, phone, whatsapp, owner_id"),
      db.from("products").select("store_id"),
      db.from("sales").select("store_id"),
      db
        .from("store_notifications")
        .select("store_id, body")
        .eq("dedup_key", COACH_DEDUP_KEY),
      db.auth.admin.listUsers({ page: 1, perPage: 200 }),
    ]);

  const testOwners = new Set(
    (users.data?.users || [])
      .filter((user) => (user.email || "").toLowerCase().endsWith(TEST_EMAIL_SUFFIX))
      .map((user) => user.id)
  );

  const productCount = new Map<string, number>();
  for (const row of products || []) {
    const id = String(row.store_id || "");
    if (!id) continue;
    productCount.set(id, (productCount.get(id) || 0) + 1);
  }
  const saleCount = new Map<string, number>();
  for (const row of sales || []) {
    const id = String(row.store_id || "");
    if (!id) continue;
    saleCount.set(id, (saleCount.get(id) || 0) + 1);
  }
  const sentAt = new Map<string, string>();
  for (const row of notices || []) {
    const id = String(row.store_id || "");
    if (id) sentAt.set(id, String(row.body || ""));
  }

  const shops: CoachShop[] = [];
  for (const store of stores || []) {
    const id = String(store.id || "");
    const slug = String(store.slug || "");
    if (!id || SKIP_SLUGS.has(slug) || testOwners.has(String(store.owner_id || ""))) continue;
    const productsN = productCount.get(id) || 0;
    const salesN = saleCount.get(id) || 0;
    if (productsN < 1 || salesN < 1) continue;
    const phone =
      coachPhoneDigits(store.whatsapp as string | null) ||
      coachPhoneDigits(store.phone as string | null);
    if (!phone) continue;
    const name = String(store.name || "Boutique");
    const lowered = name.toLowerCase();
    if (lowered.includes("test") && lowered.includes("wazo")) continue;
    const url = coachWhatsAppUrl(phone, name);
    if (!url) continue;
    shops.push({
      id,
      name,
      phone: `+${phone}`,
      url,
      products: productsN,
      sales: salesN,
      sentAt: sentAt.get(id) || null,
    });
  }

  shops.sort((a, b) => b.sales - a.sales || b.products - a.products || a.name.localeCompare(b.name));
  return shops.slice(0, 7);
}
