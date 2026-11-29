"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useI18n } from "@/contexts/I18nContext";
import { ModuleCard } from "@/components/ModuleCard";
import { languages } from "@/i18n";
import { localModules } from "@/lib/db";
import { ALL_MODULE_IDS, normalizeModuleIds } from "@/lib/modules/config";
import { savePendingModule } from "@/lib/modules/preference";
import { getLandingRegisterUrl } from "@/lib/public-urls";
import { ensureUserProfile } from "@/lib/ensure-profile";
import { setBusinessVertical } from "@/lib/onboarding";
import {
  isValidWhatsAppPhone,
  normalizeWhatsAppPhone,
  whatsappFromUser,
} from "@/lib/whatsapp-phone";
import type { Language, ModuleId } from "@/types";

function RegisterForm() {
  const { t, setLang } = useI18n();
  const { user, supabase } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [shopName, setShopName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [language, setLanguage] = useState<Language>("fr");
  const [selectedModules, setSelectedModules] = useState<ModuleId[]>(["commerce"]);
  const [showOtherActivities, setShowOtherActivities] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const fromUrl = searchParams.get("module");
    if (!fromUrl) return;
    savePendingModule(fromUrl);
    const mods = normalizeModuleIds([fromUrl]);
    setSelectedModules(mods);
    if (mods[0] && mods[0] !== "commerce") setShowOtherActivities(true);
  }, [searchParams]);

  useEffect(() => {
    if (!user) return;
    const existing = whatsappFromUser(user);
    if (existing) setWhatsapp(existing);
    const metaName = String(user.user_metadata?.full_name || "").trim();
    if (metaName && !shopName) setShopName(metaName);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- prefills once from auth user
  }, [user]);

  const toggleModule = (id: ModuleId) => {
    if (id === "commerce") return;
    setSelectedModules((prev) => {
      const withoutCommerce = prev.filter((m) => m !== "commerce");
      const next = withoutCommerce.includes(id)
        ? withoutCommerce.filter((m) => m !== id)
        : [...withoutCommerce, id];
      return next.length ? next : ["commerce"];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      window.location.href = getLandingRegisterUrl();
      return;
    }
    if (!isValidWhatsAppPhone(whatsapp)) {
      setError("Indiquez un numéro WhatsApp valide avec indicatif (ex: +228 90 00 00 00).");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const wa = normalizeWhatsAppPhone(whatsapp);
      const modules = normalizeModuleIds(selectedModules);
      localModules.save(modules);
      setBusinessVertical(modules[0]);
      const profileResult = await ensureUserProfile(supabase, user.id, wa);
      if (!profileResult.ok) {
        setError(profileResult.error);
        return;
      }

      const { error: updateError } = await supabase
        .from("profiles")
        .update({
          full_name: shopName,
          phone: wa,
          language,
          active_modules: modules,
        })
        .eq("id", user.id);
      if (updateError) throw updateError;

      await supabase.auth.updateUser({
        data: { whatsapp: wa, phone: wa, full_name: shopName },
      });

      setLang(language);
      router.push("/setup");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Impossible d'enregistrer votre profil pour le moment."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-wazo-cream px-4 py-8">
      <div className="mx-auto max-w-sm space-y-6">
        <h1 className="text-xl font-bold text-wazo-green">{t("auth.register")}</h1>
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl bg-white p-6 shadow">
          <div>
            <Label>{t("auth.shopName")}</Label>
            <Input
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              required
              className="mt-1"
            />
          </div>
          <div>
            <Label>WhatsApp (obligatoire)</Label>
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder={t("auth.phonePlaceholder")}
              required
              className="mt-1"
            />
            <p className="mt-1 text-[11px] text-gray-500">
              Pour l&apos;accompagnement et les commandes sur votre vitrine.
            </p>
          </div>
          <p className="rounded-xl bg-[#075E54]/5 px-3 py-3 text-xs text-gray-600">
            Ensuite : un produit, puis le lien Mobile Money à envoyer sur WhatsApp.
          </p>
          <button
            type="button"
            onClick={() => setShowOtherActivities((open) => !open)}
            className="text-left text-xs font-semibold text-gray-500 underline"
          >
            {showOtherActivities ? "Masquer les autres activités" : "Je ne vends pas : autre activité"}
          </button>
          {showOtherActivities ? (
            <div className="space-y-2">
              {ALL_MODULE_IDS.filter((id) => id !== "commerce").map((id) => (
                <ModuleCard
                  key={id}
                  moduleId={id}
                  enabled={selectedModules.includes(id)}
                  onToggle={toggleModule}
                />
              ))}
            </div>
          ) : null}
          <div>
            <Label>{t("auth.language")}</Label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="mt-1 flex h-11 w-full rounded-lg border border-gray-200 px-3"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? t("common.loading") : t("setup.continue")}
          </Button>
        </form>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-wazo-cream">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-wazo-green border-t-transparent" />
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
