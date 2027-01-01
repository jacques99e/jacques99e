import { existsSync, readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(root, ".env.local");
const env = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const get = (key) => {
  const processValue = process.env[key]?.trim();
  if (processValue) return processValue;
  const m = env.match(new RegExp(`^${key}=(.*)$`, "m"));
  const value = m?.[1]?.trim() ?? "";
  return value.replace(/^["']|["']$/g, "");
};

if (!process.argv.includes("--sandbox")) {
  console.error("Ce test crée uniquement une facture sandbox. Relancez avec --sandbox.");
  process.exit(1);
}

const master = get("PAYMENT_API_KEY");
const priv = get("PAYMENT_SECRET_KEY");
const token = get("PAYMENT_TOKEN");

if (!master || !priv || !token) {
  console.error("Clés PayDunya manquantes dans .env.local.");
  process.exit(1);
}

const res = await fetch("https://app.paydunya.com/sandbox-api/v1/checkout-invoice/create", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "PAYDUNYA-MASTER-KEY": master,
    "PAYDUNYA-PRIVATE-KEY": priv,
    "PAYDUNYA-TOKEN": token,
  },
  body: JSON.stringify({
    invoice: { total_amount: 9900, description: "Wazo test" },
    store: { name: "Wazo Digital" },
  }),
});

const data = await res.json().catch(() => ({}));
const checkoutUrl =
  typeof data.response_text === "string" && data.response_text.startsWith("http")
    ? data.response_text
    : typeof data.url === "string"
      ? data.url
      : null;

if (!res.ok || data.response_code !== "00" || !checkoutUrl) {
  console.error(`PayDunya sandbox a refusé la facture (HTTP ${res.status}, code ${data.response_code ?? "inconnu"}).`);
  process.exit(1);
}

console.log("PayDunya sandbox: facture créée; aucune transaction réelle.");
console.log("Lien de checkout reçu:", Boolean(checkoutUrl));
