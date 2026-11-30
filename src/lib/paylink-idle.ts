import type { SupabaseClient } from "@supabase/supabase-js";
import { sendWeeklyReportEmail } from "@/lib/email";
import { resolveStoreEmail } from "@/lib/evolution-notify";
import { paylinkOpenCount } from "@/lib/paylink-opens";
import { notifyStoreSubscribers } from "@/lib/push-server";

const SKIP_SLUGS = new Set(["hbk-boutyk-237"]);
const IDLE_KEY = "paylink_idle";
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Produit en ligne, aucune vente, lien jamais ouvert.
 * Une relance tous les 3 jours, 12 boutiques maximum par passage.
 */
export async function nudgeIdlePaylinks(db: SupabaseClient): Promise<number> {
  const { data: products } = await db
    .from("products")
    .select("store_id, name, id, created_at")
    .order("created_at", { ascending: true })
    .limit(200);

  const firstByStore = new Map<string, { name: string; id: string; created_at: string }>();
  for (const row of products || []) {
    if (!row.store_id || firstByStore.has(row.store_id)) continue;
    firstByStore.set(row.store_id, {
      name: String(row.name || "Produit"),
      id: String(row.id),
      created_at: String(row.created_at || ""),
    });
  }

  let sent = 0;
  const cutoff = Date.now() - DAY_MS;

  for (const [storeId, product] of firstByStore) {
    if (sent >= 12) break;
    const created = Date.parse(product.created_at);
    if (!Number.isFinite(created) || created > cutoff) continue;

    const { count: paid } = await db
      .from("sale_payments")
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId)
      .eq("status", "succeeded");
    if ((paid ?? 0) > 0) continue;

    const { data: notices } = await db
      .from("store_notifications")
      .select("dedup_key, body, emailed_at")
      .eq("store_id", storeId)
      .in("dedup_key", ["paylink_opens", "paylink_shared", IDLE_KEY, "pilot_coach"]);

    const byKey = new Map((notices || []).map((row) => [row.dedup_key, row]));
    if (byKey.has("pilot_coach")) continue;
    if (paylinkOpenCount(byKey.get("paylink_opens")?.body) > 0) continue;

    const lastIdle = byKey.get(IDLE_KEY)?.emailed_at
      ? Date.parse(String(byKey.get(IDLE_KEY)?.emailed_at))
      : 0;
    if (lastIdle && Date.now() - lastIdle < 3 * DAY_MS) continue;

    const { data: store } = await db
      .from("stores")
      .select("name, slug, owner_id")
      .eq("id", storeId)
      .maybeSingle();
    if (!store?.owner_id || (store.slug && SKIP_SLUGS.has(store.slug))) continue;

    const shared = Boolean(byKey.get("paylink_shared"));
    const payUrl = store.slug
      ? `https://app.wazo-digital.com/boutique/${encodeURIComponent(store.slug)}/payer?product=${encodeURIComponent(product.id)}`
      : "https://app.wazo-digital.com/products?share=1&first=1";
    const sentence = shared
      ? `Vous avez envoyé le lien de ${product.name}. Personne ne l'a ouvert. Renvoyez-le à 3 clients.`
      : `${product.name} est en ligne. Envoyez le lien de paiement à 3 clients.`;

    const now = new Date().toISOString();
    const idle = byKey.get(IDLE_KEY);
    const notice = {
      title: shared ? "Personne n'a ouvert le lien" : "Envoyez votre lien",
      body: sentence,
      href: "/products?share=1&first=1",
      read_at: null,
      emailed_at: now,
    };
    if (idle) {
      await db
        .from("store_notifications")
        .update(notice)
        .eq("store_id", storeId)
        .eq("dedup_key", IDLE_KEY);
    } else {
      await db.from("store_notifications").insert({
        store_id: storeId,
        kind: "alert",
        dedup_key: IDLE_KEY,
        ...notice,
      });
    }

    await notifyStoreSubscribers(db, storeId, {
      title: notice.title,
      body: "Renvoyez le lien Mobile Money.",
      url: "/dashboard",
    });

    const contact = await resolveStoreEmail(db, storeId, store.owner_id);
    if (contact?.email) {
      const text = [
        `Bonjour ${contact.person} !`,
        "",
        sentence,
        payUrl,
        "",
        "Jacques — Wazo Digital",
      ].join("\n");
      await sendWeeklyReportEmail({
        to: contact.email,
        storeName: store.name || "Wazo",
        subject: `${store.name || "Wazo"} — ${notice.title}`,
        html: `<p>${text.replace(/\n/g, "<br/>")}</p>`,
        text,
      });
    }
    sent += 1;
  }

  return sent;
}
