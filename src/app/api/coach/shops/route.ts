import { NextResponse } from "next/server";
import { requireAuthContext } from "@/lib/api-auth";
import { isCloudUuid } from "@/lib/cloud-uuid";
import { COACH_DEDUP_KEY, isCoachOperator, listCoachShops } from "@/lib/merchant-coach";
import { createServiceSupabase } from "@/lib/supabase/server";

async function operatorOrDeny() {
  const auth = await requireAuthContext();
  if (!auth.ok) return { ok: false as const, status: auth.status, error: auth.error };
  const { data } = await auth.serviceSupabase.auth.getUser();
  if (!isCoachOperator(data.user?.email)) {
    return { ok: false as const, status: 403, error: "Réservé à l'accompagnement Wazo." };
  }
  return { ok: true as const };
}

export async function GET() {
  const gate = await operatorOrDeny();
  if (!gate.ok) {
    return NextResponse.json({ success: false, error: gate.error }, { status: gate.status });
  }

  const db = await createServiceSupabase();
  const shops = await listCoachShops(db);
  return NextResponse.json({ success: true, shops });
}

/** Note qu'un message WhatsApp a été ouvert pour cette boutique. N'envoie rien. */
export async function POST(request: Request) {
  const gate = await operatorOrDeny();
  if (!gate.ok) {
    return NextResponse.json({ success: false, error: gate.error }, { status: gate.status });
  }

  let storeId = "";
  try {
    const body = (await request.json()) as { store_id?: string };
    storeId = String(body.store_id || "").trim();
  } catch {
    return NextResponse.json({ success: false, error: "Requête invalide." }, { status: 400 });
  }
  if (!isCloudUuid(storeId)) {
    return NextResponse.json({ success: false, error: "Boutique invalide." }, { status: 400 });
  }

  const db = await createServiceSupabase();
  const now = new Date().toISOString();
  const row = {
    title: "Message WhatsApp préparé",
    body: now,
    href: "/dashboard",
    read_at: now,
  };

  const { data: existing } = await db
    .from("store_notifications")
    .select("id")
    .eq("store_id", storeId)
    .eq("dedup_key", COACH_DEDUP_KEY)
    .maybeSingle();

  if (existing?.id) {
    await db.from("store_notifications").update(row).eq("id", existing.id);
  } else {
    await db.from("store_notifications").insert({
      store_id: storeId,
      kind: "progress",
      dedup_key: COACH_DEDUP_KEY,
      ...row,
    });
  }

  return NextResponse.json({ success: true, sentAt: now });
}
