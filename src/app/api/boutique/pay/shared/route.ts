import { NextResponse } from "next/server";
import { checkStoreAccess, requireAuthContext } from "@/lib/api-auth";
import { isCloudUuid } from "@/lib/cloud-uuid";
import { createServiceSupabase } from "@/lib/supabase/server";

const DEDUP_KEY = "paylink_shared";

/** Le commerçant a envoyé ou copié le lien de paiement. */
export async function POST(request: Request) {
  const auth = await requireAuthContext();
  if (!auth.ok) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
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

  const access = await checkStoreAccess(auth.serviceSupabase, auth.userId, storeId, "write");
  if (!access.ok) {
    return NextResponse.json({ success: false, error: access.error }, { status: access.status });
  }

  const db = await createServiceSupabase();
  const now = new Date().toISOString();
  const row = {
    title: "Lien envoyé",
    body: now,
    href: "/dashboard",
    read_at: now,
  };

  const { data: existing } = await db
    .from("store_notifications")
    .select("id")
    .eq("store_id", storeId)
    .eq("dedup_key", DEDUP_KEY)
    .maybeSingle();

  if (existing?.id) {
    await db.from("store_notifications").update(row).eq("id", existing.id);
  } else {
    await db.from("store_notifications").insert({
      store_id: storeId,
      kind: "progress",
      dedup_key: DEDUP_KEY,
      ...row,
    });
  }

  return NextResponse.json({ success: true });
}
