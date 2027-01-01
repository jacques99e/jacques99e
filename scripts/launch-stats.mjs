import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    let value = trimmed.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[trimmed.slice(0, idx).trim()] = value;
  }
  return out;
}

function mergeEnv(...sources) {
  const out = {};
  for (const source of sources) {
    for (const [key, value] of Object.entries(source)) {
      if (value) out[key] = value;
    }
  }
  return out;
}

const env = mergeEnv(
  loadEnvFile(path.join(ROOT, ".env.local")),
  loadEnvFile(path.join(ROOT, ".env.vercel.production")),
  Object.fromEntries(
    ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]
      .map((k) => [k, process.env[k]])
      .filter(([, v]) => v)
  )
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPA || !SERVICE) {
  console.error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis.");
  process.exit(1);
}

const admin = createClient(SUPA, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function fetchAllRows(table, columns, orderBy) {
  const pageSize = 1000;
  const rows = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from(table)
      .select(columns)
      .order(orderBy, { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data) throw new Error(`Lecture ${table} sans résultat.`);

    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

async function main() {
  const [stores, products, sales, subscriptions] = await Promise.all([
    fetchAllRows("stores", "id, slug, country_code, created_at", "id"),
    fetchAllRows("products", "store_id, created_at", "id"),
    fetchAllRows("sales", "store_id, created_at, payment_status", "id"),
    fetchAllRows("billing_subscriptions", "store_id, plan, status", "store_id"),
  ]);
  const { aggregateLaunchMetrics } = await import("./launch-metrics.mjs");
  const metrics = aggregateLaunchMetrics({ stores, products, sales, subscriptions });
  const countryNames = { TG: "Togo", BJ: "Bénin", unknown: "Pays non renseigné" };
  const all = metrics.all;

  console.log("=== Wazo Digital — stats lancement ===\n");
  console.log(`Boutiques réelles       : ${all.stores}`);
  console.log(`Boutiques avec produit  : ${all.storesWithProduct}`);
  console.log(`Boutiques avec vente    : ${all.storesWithSale}`);
  console.log(`Produits / ventes       : ${all.products} / ${all.sales}`);
  console.log(`Nouvelles boutiques (7j): ${all.newStores7d}`);
  console.log(`Produits / ventes (7j)  : ${all.products7d} / ${all.sales7d}`);
  console.log(`Boutiques avec vente 7/30j: ${all.storesWithSale7d} / ${all.storesWithSale30d}`);
  console.log(`Boutiques PRO/BUSINESS actives avec vente: ${all.paidStores}`);

  const percent = (numerator, denominator) =>
    denominator ? Math.round((numerator / denominator) * 100) : 0;
  console.log("\n=== Funnel commerce (agrégé) ===");
  console.log(
    `Boutique → produit      : ${percent(all.storesWithProduct, all.stores)}%`
  );
  console.log(
    `Produit → première vente: ${percent(all.storesWithProductAndSale, all.storesWithProduct)}%`
  );
  console.log(
    `Vente → PRO/BUSINESS   : ${percent(all.paidStores, all.storesWithSale)}%`
  );

  console.log("\n=== Pilote par pays (aucun nom ni contact affiché) ===");
  for (const country of ["TG", "BJ", "unknown"]) {
    const summary = metrics[country];
    console.log(
      `${countryNames[country]}: ${summary.stores} boutique(s), ${summary.storesWithProduct} avec produit, ${summary.storesWithSale} avec vente`
    );
  }

  if (all.newStores7d === 0) {
    console.log("\n→ Invitez vos pilotes : https://wazo-digital.com/guide-pilote");
  } else if (all.products === 0) {
    console.log("\n→ Les boutiques existent mais aucun produit cloud : rappeler la sync.");
  } else {
    console.log("\n→ Progression OK. Relancez les boutiques sans produit via audit:cloud.");
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
