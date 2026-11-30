const WHATSAPP_SUPPORT_DISPLAY = "+228 93 92 40 40";
const DEDUP_KEY = "pilot_coach";
const APP = "https://app.wazo-digital.com";

function digits(value) {
  return String(value || "").replace(/\D/g, "");
}

function usablePhone(value) {
  const d = digits(value);
  if (d.length < 8) return false;
  if (d.endsWith("90000000") || d.endsWith("00000000")) return false;
  return true;
}

export function pilotCoachText(storeName) {
  const name = storeName || "votre boutique";
  return [
    `Bonjour,`,
    ``,
    `Votre boutique ${name} est prête sur Wazo. Voici les 4 gestes, dans l'ordre :`,
    `1. Ouvrez ${APP} et connectez-vous.`,
    `2. Allez à la caisse, ajoutez un produit déjà en stock, choisissez Espèces, validez.`,
    `3. Appuyez sur le bouton vert « Envoyer le reçu au client ».`,
    `4. Envoyez ce reçu à Jacques au ${WHATSAPP_SUPPORT_DISPLAY}.`,
    ``,
    `Ça prend deux minutes. Le reçu qui arrive confirme que votre lien de paiement fonctionne.`,
    ``,
    `Jacques — Wazo Digital`,
  ].join("\n");
}

async function sendEmail(params) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.REPORT_EMAIL_FROM || "Wazo Digital <onboarding@wazo-digital.com>";
  if (!key) return { ok: false, error: "RESEND_API_KEY manquant" };
  let lastError = "envoi impossible";
  for (let attempt = 0; attempt < 1; attempt += 1) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: params.subject,
          html: `<p>${params.text.replace(/\n/g, "<br/>")}</p>`,
          text: params.text,
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        return { ok: false, error: (await response.text()) || response.statusText };
      }
      return { ok: true };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "envoi impossible";
    }
  }
  return { ok: false, error: lastError };
}

/**
 * Écrit aux boutiques qui vendent déjà, une seule fois.
 * dryRun : ne rien envoyer, seulement compter.
 */
export async function runPilotCoach(db, options = {}) {
  const limit = options.limit ?? 7;
  const dryRun = options.dryRun === true;
  const { data: stores } = await db
    .from("stores")
    .select("id, name, slug, phone, whatsapp, owner_id")
    .limit(200);

  const { data: productRows } = await db.from("products").select("store_id").limit(2000);
  const { data: saleRows } = await db.from("sales").select("store_id").limit(2000);
  const productCounts = new Map();
  const saleCounts = new Map();
  for (const row of productRows || []) {
    productCounts.set(row.store_id, (productCounts.get(row.store_id) || 0) + 1);
  }
  for (const row of saleRows || []) {
    saleCounts.set(row.store_id, (saleCounts.get(row.store_id) || 0) + 1);
  }

  const ranked = (stores || [])
    .filter((store) => !String(store.slug || "").includes("test"))
    .filter((store) => usablePhone(store.whatsapp || store.phone))
    .filter((store) => (productCounts.get(store.id) || 0) > 0)
    .filter((store) => (saleCounts.get(store.id) || 0) > 0)
    .sort(
      (a, b) =>
        (saleCounts.get(b.id) || 0) - (saleCounts.get(a.id) || 0) ||
        (productCounts.get(b.id) || 0) - (productCounts.get(a.id) || 0)
    );

  let sent = 0;
  let skipped = 0;
  const names = [];
  let error = "";

  for (const store of ranked) {
    if (sent >= limit) break;
    const { data: existing } = await db
      .from("store_notifications")
      .select("id")
      .eq("store_id", store.id)
      .eq("dedup_key", DEDUP_KEY)
      .maybeSingle();
    if (existing?.id) {
      skipped += 1;
      continue;
    }

    let email = "";
    if (store.owner_id) {
      const { data: userData } = await db.auth.admin.getUserById(store.owner_id);
      email = userData?.user?.email?.trim() || "";
    }
    if (!email || email.endsWith("@wazo.africa")) {
      skipped += 1;
      continue;
    }

    const text = pilotCoachText(store.name);
    const subject = `${store.name || "Votre boutique"} — envoyez un reçu WhatsApp`;
    if (!dryRun) {
      const result = await sendEmail({ to: email, subject, text });
      if (!result.ok) {
        if (!error) error = String(result.error || "envoi impossible").slice(0, 180);
        skipped += 1;
        if (options.stopOnError) break;
        continue;
      }
      await db.from("store_notifications").insert({
        store_id: store.id,
        kind: "alert",
        dedup_key: DEDUP_KEY,
        title: "Guide envoyé",
        body: "Le guide caisse + reçu WhatsApp a été envoyé par e-mail.",
        href: "/sales",
        emailed_at: new Date().toISOString(),
        read_at: new Date().toISOString(),
      });
    }
    sent += 1;
    names.push(store.name || store.slug || store.id);
  }

  return { sent, skipped, dryRun, names, error };
}
