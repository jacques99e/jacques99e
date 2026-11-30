import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import { runPilotCoach } from "../src/lib/pilot-coach.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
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
    const key = trimmed.slice(0, idx).trim();
    if (value && !process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env.vercel.production"));

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const send = process.argv.includes("--send");
const probe = process.argv.includes("--probe");
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = Number(limitArg ? limitArg.slice("--limit=".length) : probe ? 1 : 7);
const result = await runPilotCoach(db, {
  limit: Number.isFinite(limit) && limit > 0 ? limit : 7,
  dryRun: !send && !probe,
  stopOnError: probe,
});
console.log(JSON.stringify(result));
