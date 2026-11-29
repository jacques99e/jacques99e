import { apiFetch } from "@/lib/api-client";
import { isCloudUuid } from "@/lib/cloud-uuid";

/** Mémorise que le commerçant a envoyé un lien de paiement. */
export function notePaylinkShared(storeId: string | null | undefined) {
  if (!storeId || !isCloudUuid(storeId)) return;
  void apiFetch("/api/boutique/pay/shared", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ store_id: storeId }),
  }).catch(() => undefined);
}
