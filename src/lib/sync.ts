import { v4 as uuidv4 } from "uuid";
import { apiFetch } from "@/lib/api-client";
import { supabase } from "@/lib/supabase/client";
import { db } from "@/lib/db";
import { fetchCloudProducts } from "@/lib/product-cloud";
import { mirrorProductsToLegacyCatalog } from "@/lib/product-legacy-mirror";
import { isProductUuid, productToRow, rowToProduct } from "@/lib/product-db-map";
import type { Product, Sale, SyncQueueItem, DeliveryStatus } from "@/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { replaceSaleItems, saleItemProductId, upsertSaleByExternalId } from "@/lib/sale-cloud";
import { validateSalePayload } from "@/lib/sale-validation";

export async function enqueueSync(item: Omit<SyncQueueItem, "id" | "created_at">) {
  if (!db) return;
  await db.syncQueue.add({
    ...item,
    created_at: Date.now(),
  });
}

export async function syncAll(storeId: string): Promise<{ synced: number; errors: number }> {
  if (!db || !navigator.onLine) return { synced: 0, errors: 0 };

  let synced = 0;
  let errors = 0;

  const queue = await db.syncQueue.orderBy("created_at").toArray();

  for (const item of queue) {
    try {
      if (item.entity_type === "product") {
        await syncProduct(supabase, storeId, item);
      } else if (item.entity_type === "sale") {
        await syncSale(supabase, storeId, item);
      } else if (item.entity_type === "delivery") {
        await syncDelivery(storeId, item);
      }
      if (item.id) await db.syncQueue.delete(item.id);
      synced++;
    } catch {
      errors++;
    }
  }

  // Pull latest from server
  const cloud = await fetchCloudProducts(storeId);
  if (cloud && db) {
    await db.products.where("store_id").equals(storeId).delete();
    if (cloud.length > 0) {
      await db.products.bulkPut(cloud.map((p) => ({ ...p, _pendingSync: false })));
    }
    mirrorProductsToLegacyCatalog(cloud);
  }

  try {
    const { syncStoreToCloud } = await import("@/lib/cloud-sync");
    await syncStoreToCloud(storeId);
  } catch {
    // Cloud sync optional if tables not migrated yet
  }

  return { synced, errors };
}

async function syncProduct(
  supabase: SupabaseClient,
  storeId: string,
  item: SyncQueueItem
) {
  const payload = item.payload as unknown as Product;

  if (item.action === "create" || item.action === "update") {
    const hasServerId = Boolean(payload.id && isProductUuid(payload.id));
    const row = productToRow({ ...payload, store_id: storeId });
    const query = hasServerId
      ? supabase
          .from("products")
          .update(row)
          .eq("id", payload.id)
          .eq("store_id", storeId)
          .select()
          .single()
      : supabase.from("products").insert(row).select().single();

    const { data, error } = await query;
    if (error) throw error;

    if (data) {
      const saved = rowToProduct(data as Record<string, unknown>);
      if (payload._localId) {
        await db.products.delete(payload._localId);
      } else if (payload.id && !isProductUuid(payload.id)) {
        await db.products.delete(payload.id);
      }
      await db.products.put({ ...saved, _pendingSync: false });
    }
  } else if (item.action === "delete") {
    const payload = item.payload as { id?: string; store_id?: string };
    const id = payload?.id || item.entity_id;
    const sid = payload?.store_id || storeId;
    if (isProductUuid(id)) {
      const response = await apiFetch("/api/products", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, store_id: sid }),
      });
      const result = (await response.json()) as { success?: boolean; error?: string };
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Suppression produit impossible.");
      }
    }
  }
}

async function syncDelivery(storeId: string, item: SyncQueueItem) {
  const payload = item.payload as {
    id?: string;
    status?: DeliveryStatus;
    signature_data?: string;
  };
  const id = payload.id || item.entity_id;
  if (!id) return;

  const response = await apiFetch("/api/logistics/deliveries", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id,
      status: payload.status,
      signature_data: payload.signature_data,
    }),
  });
  const result = (await response.json()) as { error?: string };
  if (!response.ok) {
    throw new Error(result.error || "Mise a jour livraison impossible.");
  }
}

async function syncSale(
  supabase: SupabaseClient,
  storeId: string,
  item: SyncQueueItem
) {
  const payload = item.payload as unknown as Sale & { items: Array<{
    product_id: string;
    product_name: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
  }> };

  const localRef = payload._localId || payload.id;
  const validation = validateSalePayload(
    payload.total_amount,
    payload.items
  );
  if (!validation.ok) throw new Error(validation.error);
  const total = validation.total;

  const result = await upsertSaleByExternalId(supabase, storeId, {
    total_amount: total,
    total,
    payment_method: payload.payment_method ?? "cash",
    payment_status: payload.payment_status ?? "completed",
    external_local_id: localRef,
  });

  if ("error" in result) throw new Error(result.error);
  const sale = { id: result.id };

  if (payload.items?.length) {
    const itemsResult = await replaceSaleItems(
      supabase,
      sale.id,
      payload.items.map((i) => ({
        product_id: saleItemProductId(i.product_id),
        product_name: i.product_name,
        quantity: i.quantity,
        unit_price: i.unit_price,
        subtotal: i.subtotal,
      }))
    );
    if ("error" in itemsResult) throw new Error(itemsResult.error);
  }

  // Update stock on server
  for (const i of payload.items || []) {
    if (!i.product_id || !isProductUuid(String(i.product_id))) continue;

    const { data: product } = await supabase
      .from("products")
      .select("stock")
      .eq("id", i.product_id)
      .single();

    if (product) {
      await supabase
        .from("products")
        .update({ stock: Math.max(0, Number(product.stock) - i.quantity) })
        .eq("id", i.product_id)
        .eq("store_id", storeId);
    }
  }

  if (payload._localId) {
    await db.sales.where("_localId").equals(payload._localId).modify({
      id: sale.id,
      _pendingSync: false,
    });
  }
}

export function generateLocalId(): string {
  return `local-${uuidv4()}`;
}
