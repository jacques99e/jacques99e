/**
 * Audit Supabase: buckets, tables, RLS smoke tests, storage policies (via SQL if SUPABASE_DB_URL).
 */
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
    if (value) out[trimmed.slice(0, idx).trim()] = value;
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
    ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL"]
      .map((k) => [k, process.env[k]])
      .filter(([, v]) => v)
  )
);

const SUPA = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const DB_URL = env.SUPABASE_DB_URL;

if (!SUPA || !SERVICE) {
  console.error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis.");
  process.exit(1);
}

const REQUIRED_BUCKETS = ["product-images", "course-media", "certificates", "health-docs"];

const CRITICAL_TABLES = [
  "profiles",
  "stores",
  "store_members",
  "products",
  "sales",
  "sale_items",
  "crm_clients",
  "health_appointments",
  "courses",
  "course_modules",
  "course_enrollments",
  "billing_subscriptions",
  "billing_payments",
  "audit_logs",
  "deliveries",
  "push_subscriptions",
  "blockchain_assets",
  "store_modules",
];

const admin = createClient(SUPA, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const anon = ANON
  ? createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const issues = [];
const fixes = [];
const skipped = [];
const ALLOW_PRODUCTION_TEST_MUTATIONS =
  process.env.ALLOW_PRODUCTION_TEST_MUTATIONS === "true";

function markSkipped(check) {
  skipped.push(check);
  console.log(`[skip] ${check}`);
}

async function checkBuckets() {
  const { data, error } = await admin.storage.listBuckets();
  if (error) {
    issues.push(`[storage] listBuckets: ${error.message}`);
    return;
  }
  const ids = new Set((data || []).map((b) => b.id));
  for (const id of REQUIRED_BUCKETS) {
    if (!ids.has(id)) issues.push(`[storage] Bucket manquant: ${id}`);
    else console.log(`[ok] bucket ${id}`);
  }
}

async function checkTables() {
  for (const table of CRITICAL_TABLES) {
    const { error, count } = await admin.from(table).select("*", { count: "exact", head: true });
    if (error) {
      issues.push(`[table] ${table}: ${error.message} (${error.code || "?"})`);
    } else {
      console.log(`[ok] table ${table} (${count ?? 0} rows)`);
    }
  }
}

const SENSITIVE_ANON_TABLES = [
  "profiles",
  "audit_logs",
  "billing_subscriptions",
  "billing_payments",
  "store_members",
  "sales",
  "crm_clients",
];

async function checkAnonRls() {
  if (!anon) {
    console.log("[skip] anon key absent — test RLS anon ignoré");
    return;
  }

  for (const table of SENSITIVE_ANON_TABLES) {
    const { data, error } = await anon.from(table).select("*").limit(1);
    if (!error && data?.length) {
      issues.push(`[rls] anon peut lire ${table} sans auth`);
    } else if (error) {
      console.log(`[ok] anon bloqué sur ${table}`);
    } else {
      console.log(`[ok] anon ${table} vide ou inaccessible`);
    }
  }

  const { data: publicStores } = await anon
    .from("stores")
    .select("id, name, is_public")
    .eq("is_public", true)
    .limit(3);
  if (publicStores?.length) {
    console.log(
      `[ok] lecture publique stores (${publicStores.length} boutique(s) is_public=true — attendu)`
    );
  } else {
    console.log("[info] aucune boutique publique visible en anon");
  }

  const { data: privateStores } = await anon
    .from("stores")
    .select("id")
    .eq("is_public", false)
    .limit(1);
  if (privateStores?.length) {
    issues.push("[rls] anon peut lire des stores is_public=false");
  } else {
    console.log("[ok] stores privées non lisibles en anon");
  }
}

async function checkStorageUpload() {
  if (!ALLOW_PRODUCTION_TEST_MUTATIONS) {
    markSkipped("test d'upload/suppression Storage (définir ALLOW_PRODUCTION_TEST_MUTATIONS=true)");
    return;
  }

  const path = `audit/${Date.now()}.txt`;
  const buffer = Buffer.from("wazo-audit");
  const { error } = await admin.storage.from("product-images").upload(path, buffer, {
    contentType: "text/plain",
    upsert: true,
  });
  if (error) {
    issues.push(`[storage] upload test échoué: ${error.message}`);
    return;
  }
  const { error: removeError } = await admin.storage.from("product-images").remove([path]);
  if (removeError) {
    issues.push(`[storage] suppression du fichier de test échouée: ${removeError.message}`);
    return;
  }
  console.log("[ok] upload storage product-images (service role)");
}

async function checkMigration013() {
  const { error } = await admin.from("blockchain_assets").select("celo_tx_hash").limit(1);
  if (error?.message?.includes("celo_tx_hash")) {
    issues.push("[migration] 013 Celo non appliquée (colonne celo_tx_hash absente)");
  } else if (error?.code === "42P01") {
    console.log("[info] table blockchain_assets absente (module non utilisé)");
  } else if (error) {
    issues.push(`[migration] blockchain_assets: ${error.message}`);
  } else {
    console.log("[ok] migration 013 Celo (colonnes présentes)");
  }
}

async function applyMigration015IfPossible() {
  if (!DB_URL) return;

  let postgres;
  try {
    postgres = (await import("postgres")).default;
  } catch {
    return;
  }

  const migrationPath = path.join(ROOT, "supabase/migrations/015_sales_external_id_unique.sql");
  if (!fs.existsSync(migrationPath)) return;

  const sql = fs.readFileSync(migrationPath, "utf8");
  const db = postgres(DB_URL, { max: 1 });
  try {
    const applied = await db`
      SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = '015'
    `;
    if (applied.length) {
      console.log("[ok] migration 015 déjà appliquée");
      return;
    }
    if (!ALLOW_PRODUCTION_TEST_MUTATIONS) {
      markSkipped("application migration 015 (définir ALLOW_PRODUCTION_TEST_MUTATIONS=true)");
      return;
    }

    await db.unsafe(sql);
    await db`
      INSERT INTO supabase_migrations.schema_migrations (version)
      VALUES ('015')
      ON CONFLICT DO NOTHING
    `;
    fixes.push("migration 015 (ventes cloud + RLS) appliquée");
    console.log("[fixed] migration 015 appliquée");
  } catch (e) {
    issues.push(`[migration] 015: ${e.message}`);
  } finally {
    await db.end({ timeout: 5 });
  }
}

async function checkSalesCloudWrite() {
  if (!ALLOW_PRODUCTION_TEST_MUTATIONS) {
    markSkipped("test d'écriture/suppression d'une vente (définir ALLOW_PRODUCTION_TEST_MUTATIONS=true)");
    return;
  }

  const { data: store } = await admin
    .from("stores")
    .select("id")
    .eq("slug", "boutique-test-roles-wazo")
    .maybeSingle();
  if (!store?.id) {
    issues.push("[sales] boutique test introuvable pour smoke test");
    return;
  }

  const extId = `audit-${Date.now()}`;
  const { data: row, error } = await admin
    .from("sales")
    .insert({
      store_id: store.id,
      total_amount: 1,
      total: 1,
      payment_method: "cash",
      payment_status: "completed",
      external_local_id: extId,
    })
    .select("id")
    .single();

  if (error) {
    issues.push(`[sales] insert cloud: ${error.message}`);
    return;
  }
  const { error: deleteError } = await admin.from("sales").delete().eq("id", row.id);
  if (deleteError) {
    issues.push(`[sales] suppression de la vente de test échouée: ${deleteError.message}`);
    return;
  }
  console.log("[ok] écriture ventes cloud (service role)");
}

async function checkStoragePoliciesSql() {
  if (!DB_URL) {
    markSkipped("audit SQL RLS/migrations (SUPABASE_DB_URL absent)");
    console.log("       Ajoutez SUPABASE_DB_URL dans .env.local pour audit complet.");
    return;
  }

  let postgres;
  try {
    postgres = (await import("postgres")).default;
  } catch {
    issues.push("[sql] package postgres manquant — npm install postgres");
    return;
  }

  const db = postgres(DB_URL, { max: 1 });
  try {
    const migrations = await db`
      SELECT version FROM supabase_migrations.schema_migrations ORDER BY version
    `;
    const versions = new Set(migrations.map((r) => r.version));
    console.log(`[ok] ${versions.size} migrations appliquées`);

    const localVersions = fs
      .readdirSync(path.join(ROOT, "supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .map((f) => f.split("_")[0]);
    const duplicateVersions = localVersions.filter(
      (version, index) => localVersions.indexOf(version) !== index
    );
    if (duplicateVersions.length) {
      issues.push(
        `[migration] Version locale dupliquée: ${[...new Set(duplicateVersions)].join(", ")}`
      );
    }
    const unmatchedVersions = [...new Set(localVersions)].filter((version) => !versions.has(version));
    if (unmatchedVersions.length) {
      markSkipped(
        "rapprochement des migrations locales avec l'historique Supabase (les identifiants locaux ne correspondent pas tous)"
      );
    }

    const noRls = await db`
      SELECT c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND NOT c.relrowsecurity
        AND c.relname NOT LIKE 'pg_%'
      ORDER BY 1
    `;
    for (const row of noRls) {
      issues.push(`[security] RLS désactivé sur public.${row.table_name}`);
    }
    if (noRls.length === 0) console.log("[ok] RLS activé sur toutes les tables public");

    const moduleDrift = await db`
      WITH module_sets AS (
        SELECT s.id,
          ARRAY(
            SELECT DISTINCT module_id
            FROM unnest(COALESCE(s.modules, ARRAY[]::text[])) AS module_id
            ORDER BY module_id
          ) AS store_modules,
          COALESCE((
            SELECT array_agg(sm.module_id ORDER BY sm.module_id)
            FROM public.store_modules sm
            WHERE sm.store_id = s.id AND sm.enabled
          ), ARRAY['commerce']::text[]) AS enabled_modules
        FROM public.stores s
      )
      SELECT count(*)::int AS mismatches
      FROM module_sets
      WHERE store_modules IS DISTINCT FROM enabled_modules
    `;
    if (moduleDrift[0].mismatches === 0) {
      console.log("[ok] stores.modules aligné sur store_modules actif");
    } else {
      issues.push(`[modules] ${moduleDrift[0].mismatches} boutique(s) désynchronisée(s)`);
    }

    const buckets = await db`
      SELECT id, public FROM storage.buckets ORDER BY id
    `;
    const bucketIds = new Set(buckets.map((b) => b.id));
    for (const id of REQUIRED_BUCKETS) {
      if (!bucketIds.has(id)) issues.push(`[storage-db] Bucket absent en base: ${id}`);
    }

    const enrollmentDedupIndex = await db`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'course_enrollments'
        AND indexdef ILIKE '%CREATE UNIQUE INDEX%'
        AND indexdef ILIKE '%(course_id, student_name_normalized)%'
        AND indexdef ILIKE '%student_name_normalized IS NOT NULL%'
    `;
    if (enrollmentDedupIndex.length) {
      console.log("[ok] index unique cours + nom apprenant normalisé présent");
    } else {
      issues.push("[migration] 018 index unique des inscriptions par cours et nom normalisé absent");
    }

    const imagePolicies = await db`
      SELECT policyname, cmd, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'storage' AND tablename = 'objects'
        AND (
          (cmd = 'SELECT' AND qual ILIKE '%product-images%')
          OR policyname IN ('Owners delete images', 'Owners update images')
          OR cmd = 'INSERT'
        )
    `;
    const publicImageRead = imagePolicies.some(
      (policy) => policy.cmd === "SELECT" && policy.qual?.toLowerCase().includes("product-images")
    );
    const ownerImageDelete = imagePolicies.some(
      (policy) => policy.policyname === "Owners delete images" && policy.cmd === "DELETE"
    );
    const ownerImageUpdate = imagePolicies.some(
      (policy) => policy.policyname === "Owners update images" && policy.cmd === "UPDATE"
    );
    const unexpectedStorageInsert = imagePolicies.some(
      (policy) =>
        policy.cmd === "INSERT" &&
        !(
          policy.policyname === "auth_upload_course_own" &&
          policy.with_check?.toLowerCase().includes("course-media") &&
          policy.with_check?.toLowerCase().includes("auth.uid")
        )
    );

    if (!publicImageRead) {
      issues.push("[storage-policy] Lecture publique product-images manquante");
    }
    if (!ownerImageDelete) {
      issues.push("[storage-policy] Politique de suppression propriétaire product-images manquante");
    }
    if (!ownerImageUpdate) {
      issues.push("[storage-policy] Politique de mise à jour propriétaire product-images manquante");
    }
    if (unexpectedStorageInsert) {
      issues.push("[storage-policy] Politique INSERT Storage inattendue pour le modèle server-only");
    } else {
      console.log("[ok] upload product-images réservé à l'API serveur");
    }
    if (publicImageRead && ownerImageDelete && ownerImageUpdate) {
      console.log("[ok] politiques de lecture et gestion propriétaire product-images présentes");
    }

    const securityDefinerNoPath = await db`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.prosecdef
        AND (p.proconfig IS NULL OR NOT EXISTS (
          SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'
        ))
    `;
    for (const row of securityDefinerNoPath) {
      issues.push(`[security] FUNCTION ${row.proname}() SECURITY DEFINER sans search_path fixe`);
    }
    if (securityDefinerNoPath.length === 0) {
      console.log("[ok] fonctions SECURITY DEFINER avec search_path");
    }
  } catch (e) {
    issues.push(`[sql] ${e.message}`);
  } finally {
    await db.end({ timeout: 5 });
  }
}

async function main() {
  console.log("=== Audit Supabase ===\n");
  await checkBuckets();
  await checkTables();
  await checkAnonRls();
  await checkStorageUpload();
  await checkMigration013();
  await applyMigration015IfPossible();
  await checkSalesCloudWrite();
  await checkStoragePoliciesSql();

  console.log("\n=== Résumé ===");
  if (fixes.length) {
    console.log(`Corrections appliquées (${fixes.length}):`);
    for (const f of fixes) console.log(`  + ${f}`);
  }
  if (issues.length === 0) {
    if (skipped.length) {
      console.log(`\nAudit incomplet — ${skipped.length} vérification(s) non exécutée(s):`);
      for (const check of skipped) console.log(`  - ${check}`);
      process.exit(1);
    }
    console.log("Aucun problème détecté.");
    return;
  }
  console.log(`${issues.length} problème(s):\n`);
  for (const i of issues) console.log(`  - ${i}`);
  if (skipped.length) {
    console.log(`\nVérifications non exécutées (${skipped.length}):`);
    for (const check of skipped) console.log(`  - ${check}`);
  }

  process.exit(1);
}

main();
