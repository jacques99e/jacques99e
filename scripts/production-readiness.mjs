#!/usr/bin/env node
/**
 * Vérification production complète (local + prod).
 * Usage: node scripts/production-readiness.mjs
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(SCRIPTS, "..");
const LANDING_CANDIDATES = [
  path.resolve(ROOT, "..", "landing-jacques99e"),
  path.resolve(ROOT, "..", "Landing"),
];
const LANDING =
  LANDING_CANDIDATES.find((candidate) => fs.existsSync(candidate)) ?? LANDING_CANDIDATES[0];
const APP = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.wazo-digital.com";
const SITE = process.env.NEXT_PUBLIC_LANDING_URL?.trim() || "https://wazo-digital.com";

function loadEnv() {
  const out = {};
  for (const p of [path.join(ROOT, ".env.local"), path.join(LANDING, ".env.local"), path.join(ROOT, ".env.vercel.production")]) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i === -1) continue;
      const v = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
      if (v) out[t.slice(0, i).trim()] = v;
    }
  }
  return out;
}

function run(label, cmd, args, cwd = ROOT) {
  console.log(`\n▶ ${label}`);
  const executable = cmd === "node" ? process.execPath : cmd;
  const r = spawnSync(executable, args, { cwd, stdio: "inherit", shell: false });
  return r.status === 0;
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

async function testSalesApi(env) {
  console.log("\n▶ API ventes (owner test)");
  const email = process.env.E2E_OWNER_EMAIL?.trim();
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) {
    console.log("[!!] définir E2E_OWNER_EMAIL et E2E_OWNER_PASSWORD (aucun compte par défaut)");
    return false;
  }
  if (process.env.ALLOW_PRODUCTION_TEST_MUTATIONS !== "true") {
    console.log("[!!] test de vente production refusé; définir ALLOW_PRODUCTION_TEST_MUTATIONS=true après vérification du compte de test");
    return false;
  }
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey || !env.SUPABASE_SERVICE_ROLE_KEY) {
    console.log("[!!] clés Supabase nécessaires au test manquantes");
    return false;
  }

  const { createClient } = await import("@supabase/supabase-js");
  let accessToken = "";

  const authRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const auth = await authRes.json().catch(() => ({}));
  if (authRes.ok && auth.access_token) {
    accessToken = auth.access_token;
  } else {
    const msg = String(auth.error_description || auth.msg || auth.error || authRes.status);
    if (!/captcha/i.test(msg) || !env.SUPABASE_SERVICE_ROLE_KEY) {
      console.log(`[!!] auth: ${msg}`);
      return false;
    }
    // CAPTCHA Auth actif → session via magic link admin (scripts uniquement)
    const adminAuth = createClient(supabaseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: linkData, error: linkError } = await adminAuth.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    if (linkError || !linkData?.properties?.hashed_token) {
      console.log(`[!!] auth magiclink: ${linkError?.message || "no token"}`);
      return false;
    }
    const anon = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: otp, error: otpError } = await anon.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token,
      type: "email",
    });
    if (otpError || !otp?.session?.access_token) {
      console.log(`[!!] auth verifyOtp: ${otpError?.message || "no session"}`);
      return false;
    }
    accessToken = otp.session.access_token;
    console.log("[ok] auth via magiclink admin (CAPTCHA contourné pour script)");
  }

  const admin = createClient(supabaseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const { data: store } = await admin
    .from("stores")
    .select("id")
    .eq("slug", "boutique-test-roles-wazo")
    .single();
  if (!store?.id) {
    console.log("[!!] boutique test introuvable");
    return false;
  }

  const extId = `prod-ready-${Date.now()}`;
  const res = await fetch(`${APP}/api/sales`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      store_id: store.id,
      external_local_id: extId,
      total_amount: 100,
      payment_method: "cash",
      items: [{ product_name: "Test prod ready", quantity: 1, unit_price: 100, subtotal: 100 }],
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.success) {
    console.log(`[!!] POST /api/sales → ${res.status}`, body.error || body);
    return false;
  }
  console.log(`[ok] POST /api/sales → ${body.id}`);
  await admin.from("sales").delete().eq("id", body.id);
  console.log("[ok] test vente supprimée");
  return true;
}

console.log(`=== Wazo Digital — production readiness ${new Date().toISOString().slice(0, 10)} ===`);

const env = loadEnv();
const checks = [];

const versionLabel = (body) => (body.version ? ` v${body.version}` : "");

const landingHealth = await fetchJson(`${SITE}/api/health`);
checks.push(landingHealth.ok && landingHealth.body.ok === true);
console.log(
  landingHealth.ok ? `[ok] landing health${versionLabel(landingHealth.body)}` : `[!!] landing health`
);

const appHealth = await fetchJson(`${APP}/api/health`);
checks.push(appHealth.ok && appHealth.body.ok === true);
console.log(appHealth.ok ? `[ok] app health${versionLabel(appHealth.body)}` : `[!!] app health`);
if (appHealth.body.serviceRole === false) console.log("[!!] SUPABASE_SERVICE_ROLE_KEY manquant Vercel");
if (appHealth.body.crons === false || appHealth.body.crons?.configured === false) {
  console.log("[!!] CRON_SECRET manquant Vercel");
}

const gscRes = await fetch(SITE, { cache: "no-store" });
const gscHtml = await gscRes.text();
const gscOk = gscHtml.includes("google-site-verification");
console.log(gscOk ? "[ok] balise Google Search Console" : "[ ] balise GSC absente");

checks.push(await testSalesApi(env));

checks.push(run("Audit Supabase", "node", ["scripts/audit-supabase.mjs"]));
checks.push(run("Audit Vercel env", "node", ["scripts/audit-vercel.mjs"]));
checks.push(run("Stats lancement", "node", ["scripts/launch-stats.mjs"]));

if (fs.existsSync(LANDING)) {
  checks.push(run("Monitor production", "node", ["scripts/monitor-production.mjs"], LANDING));
  checks.push(run("Launch verify", "node", ["scripts/launch-verify.mjs"], LANDING));
}

console.log("\n=== Résumé ===");
const failed = checks.filter((c) => !c).length;
if (failed === 0) {
  console.log("Prêt pour la production (vérifications automatiques OK).");
  console.log("\nActions manuelles restantes :");
  console.log("  1. Lire les vérifications ignorées; tout test ou correctif en écriture exige ALLOW_PRODUCTION_TEST_MUTATIONS=true.");
  console.log("  2. GSC : Vérifier propriété + soumettre sitemap");
  console.log("  3. Recruter pilotes 2–5 : npm run pilot:prospects (Landing)");
} else {
  console.log(`${failed} vérification(s) en échec — corriger avant go-live public.`);
  process.exit(1);
}
