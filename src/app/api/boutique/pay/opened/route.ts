import { NextResponse } from "next/server";
import { sendWeeklyReportEmail } from "@/lib/email";
import { paylinkOpenBody, paylinkOpenCount } from "@/lib/paylink-opens";
import { notifyStoreSubscribers } from "@/lib/push-server";
import { allowIp } from "@/lib/rate-limit";
import { resolveStoreEmail } from "@/lib/evolution-notify";
import { createServiceSupabase } from "@/lib/supabase/server";
import { isSafeStoreSlug } from "@/lib/utils";

const DEDUP_KEY = "paylink_opens";

/**
 * Le client a ouvert la page de paiement. Un compteur par boutique,
 * pour dire au commerçant si le lien a été vu.
 */
export async function POST(request: Request) {
  if (!(await allowIp(request, "paylink-open", 30, 60 * 60 * 1000))) {
    return NextResponse.json({ success: true, recorded: false });
  }

  let slug = "";
  try {
    const body = (await request.json()) as { slug?: string };
    slug = String(body.slug || "").trim();
  } catch {
    return NextResponse.json({ success: false }, { status: 400 });
  }
  if (!isSafeStoreSlug(slug)) {
    return NextResponse.json({ success: false }, { status: 400 });
  }

  try {
    const db = await createServiceSupabase();
    const { data: store } = await db
      .from("stores")
      .select("id, name, owner_id")
      .eq("slug", slug)
      .eq("is_public", true)
      .maybeSingle();
    if (!store?.id) return NextResponse.json({ success: true, recorded: false });

    const { count: paidCount } = await db
      .from("sale_payments")
      .select("id", { count: "exact", head: true })
      .eq("store_id", store.id)
      .eq("status", "succeeded");
    if ((paidCount ?? 0) > 0) {
      return NextResponse.json({ success: true, recorded: false });
    }

    const { data: existing } = await db
      .from("store_notifications")
      .select("id, body, emailed_at")
      .eq("store_id", store.id)
      .eq("dedup_key", DEDUP_KEY)
      .maybeSingle();

    const next = paylinkOpenCount(existing?.body) + 1;
    const message = paylinkOpenBody(next);
    const row = {
      title: "Votre lien a été ouvert",
      body: message,
      href: "/products?share=1&first=1",
      read_at: null,
    };
    if (existing?.id) {
      await db.from("store_notifications").update(row).eq("id", existing.id);
    } else {
      await db.from("store_notifications").insert({
        store_id: store.id,
        kind: "alert",
        dedup_key: DEDUP_KEY,
        ...row,
      });
    }

    const lastAlert = existing?.emailed_at ? Date.parse(existing.emailed_at) : 0;
    const due = !lastAlert || Date.now() - lastAlert > 20 * 60 * 60 * 1000;
    if (due) {
      try {
        await notifyStoreSubscribers(db, store.id, {
          title: "Votre lien a été ouvert",
          body: "Personne n'a payé. Renvoyez le lien.",
          url: "/dashboard",
        });
        const contact = await resolveStoreEmail(db, store.id, store.owner_id);
        if (contact?.email) {
          const text = [
            `Bonjour ${contact.person} !`,
            "",
            `${store.name || "Votre boutique"} : ${message}`,
            "Ouvrez Wazo et renvoyez le lien Mobile Money.",
            "https://app.wazo-digital.com/dashboard",
          ].join("\n");
          await sendWeeklyReportEmail({
            to: contact.email,
            storeName: store.name || "Wazo",
            subject: `${store.name || "Wazo"} — votre lien a été ouvert`,
            html: `<p>${text.replace(/\n/g, "<br/>")}</p>`,
            text,
          });
        }
        await db
          .from("store_notifications")
          .update({ emailed_at: new Date().toISOString() })
          .eq("store_id", store.id)
          .eq("dedup_key", DEDUP_KEY);
      } catch {
        // Le compteur reste enregistré même si l'alerte n'est pas partie.
      }
    }

    return NextResponse.json({ success: true, recorded: true });
  } catch {
    return NextResponse.json({ success: true, recorded: false });
  }
}
