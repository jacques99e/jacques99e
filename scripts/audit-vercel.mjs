#!/usr/bin/env node
/**
 * Audit Vercel production (sans CLI) : health, crons, déploiements récents.
 */
const APP_HEALTH = process.env.MONITOR_APP_URL?.trim() || "https://app.wazo-digital.com/api/health";
const LANDING_HEALTH =
  process.env.MONITOR_LANDING_URL?.trim() || "https://wazo-digital.com/api/health";
const LANDING_ORIGIN = LANDING_HEALTH.replace(/\/api\/health\/?$/, "");
const APP_ORIGIN = APP_HEALTH.replace(/\/api\/health\/?$/, "");

const issues = [];
const warnings = [];

async function fetchJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

async function checkHealth(name, url) {
  const { res, body } = await fetchJson(url);
  if (!res.ok || body.ok !== true) {
    issues.push(`${name}: health KO (${res.status})`);
    return null;
  }
  console.log(`[ok] ${name}${body.version ? ` v${body.version}` : ""}`);
  return body;
}

async function checkAppConfig(health) {
  if (!health) return;

  if ("serviceRole" in health && health.serviceRole === false) {
    issues.push("app: SUPABASE_SERVICE_ROLE_KEY manquant sur Vercel");
  } else if (health.serviceRole === true) {
    console.log("[ok] app service role configuré");
  }

  if (health.crons === false || health.crons?.configured === false) {
    issues.push(
      "app: CRON_SECRET manquant — crons Vercel (rapport, push, indexation) renvoient 401"
    );
  } else if (health.crons === true || health.crons?.configured === true) {
    console.log("[ok] app CRON_SECRET configuré");
  } else if (!("crons" in health)) {
    console.log("[info] app health n'expose pas l'etat de CRON_SECRET");
  }

  if ("email" in health) {
    const emailOk =
      health.email === true ||
      health.email?.resendConfigured === true ||
      health.email?.simulate === true;
    if (!emailOk) {
      warnings.push("app: RESEND_API_KEY absent — rapports hebdo désactivés");
    } else {
      console.log("[ok] app email (Resend ou simulation)");
    }
  }

  if ("push" in health) {
    const pushOk = health.push === true || health.push?.configured === true;
    if (!pushOk) {
      warnings.push("app: clés VAPID absentes — alertes push cron inactives");
    } else {
      console.log("[ok] app push VAPID configuré");
    }
  }

  if (health.payment) {
    const payOk =
      health.payment.configured === true || health.payment.paydunyaConfigured === true;
    if (!payOk) warnings.push("app: clés PayDunya incomplètes");
  }

  if (health.celo && !health.celo.configured) {
    warnings.push("app: Celo non configuré (traçabilité on-chain)");
  }
}

async function checkCronGuard() {
  const res = await fetch(`${APP_ORIGIN}/api/cron/weekly-report`, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && body.error === "Unauthorized") {
    console.log("[ok] crons protégés (401 sans secret)");
    return;
  }
  if (res.status === 200) {
    warnings.push("cron: accessible sans Authorization — vérifier CRON_SECRET en prod");
    return;
  }
  warnings.push(`cron: réponse inattendue ${res.status}`);
}

async function checkPaymentCallbackGuard() {
  const tx = `READINESS-PROBE-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const res = await fetch(
    `${APP_ORIGIN}/api/payments/momo/callback?tx=${encodeURIComponent(tx)}`,
    { cache: "no-store" }
  );
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) {
    console.log("[ok] callback paiement protégé (401 sans signature)");
    return;
  }
  if (res.status === 503) {
    issues.push("paiement: PAYMENT_CALLBACK_SECRET absent en production");
    return;
  }
  issues.push(`paiement: refus callback inattendu (${res.status})`);
}

async function checkPublicPages() {
  const landingPages = ["/", "/guide-pilote"];
  for (const p of landingPages) {
    const url = `${LANDING_ORIGIN}${p}`;
    const res = await fetch(url, { cache: "no-store", redirect: "follow" });
    if (res.status >= 500) {
      issues.push(`landing ${p}: HTTP ${res.status}`);
    } else {
      console.log(`[ok] landing ${p} → ${res.status}`);
    }
  }

  const appPath = "/boutique/boutique-test-roles-wazo";
  const res = await fetch(`${APP_ORIGIN}${appPath}`, { cache: "no-store", redirect: "follow" });
  if (res.status >= 500) {
    issues.push(`app ${appPath}: HTTP ${res.status}`);
  } else {
    console.log(`[ok] app ${appPath} → ${res.status}`);
  }
}

async function main() {
  console.log("=== Audit Vercel (production) ===\n");

  const landing = await checkHealth("landing", LANDING_HEALTH);
  const app = await checkHealth("app", APP_HEALTH);

  if (landing) {
    if ("supabase" in landing) {
      if (!landing.supabase) {
        warnings.push("landing: variables Supabase publiques manquantes");
      }
    } else {
      console.log("[info] landing health n'expose pas l'etat de configuration Supabase");
    }

    if ("appUrl" in landing) {
      if (!landing.appUrl) {
        warnings.push("landing: NEXT_PUBLIC_APP_URL manquant");
      }
    } else {
      console.log("[info] landing health n'expose pas NEXT_PUBLIC_APP_URL");
    }
  }

  await checkAppConfig(app);
  await checkCronGuard();
  await checkPaymentCallbackGuard();
  await checkPublicPages();

  console.log("\n=== Résumé ===");
  if (warnings.length) {
    console.log(`Avertissements (${warnings.length}):`);
    for (const w of warnings) console.log(`  ! ${w}`);
  }
  if (issues.length === 0) {
    console.log("Aucune erreur bloquante détectée.");
    if (warnings.length) process.exit(0);
    return;
  }
  console.log(`Erreurs (${issues.length}):`);
  for (const i of issues) console.log(`  - ${i}`);
  console.log("\n→ Corriger : vercel login puis");
  console.log("  powershell -ExecutionPolicy Bypass -File scripts/setup-vercel-sync-notify.ps1");
  console.log("  powershell -ExecutionPolicy Bypass -File scripts/setup-vercel-payment-live.ps1");
  process.exit(1);
}

main();
