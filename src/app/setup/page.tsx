"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useI18n } from "@/contexts/I18nContext";
import { ModuleCard } from "@/components/ModuleCard";
import { localModules, localStore } from "@/lib/db";
import { ALL_MODULE_IDS, getModuleConfig, normalizeModuleIds } from "@/lib/modules/config";
import {
  applyPendingModule,
  billingCheckoutPath,
  isPaidVitrinePlan,
  readPendingPlan,
  readPendingPlanPay,
} from "@/lib/modules/preference";
import { setBusinessVertical } from "@/lib/onboarding";
import { apiFetch } from "@/lib/api-client";
import { ensureUserProfile } from "@/lib/ensure-profile";
import { trackMetaStartTrial } from "@/lib/meta-pixel";
import { mapErrorToUserMessage } from "@/lib/user-messages";
import { slugify } from "@/lib/utils";
import {
  isValidWhatsAppPhone,
  normalizeWhatsAppPhone,
  whatsappFromUser,
} from "@/lib/whatsapp-phone";
import type { ModuleId, Store } from "@/types";

export default function SetupPage() {
  const { t } = useI18n();
  const { user, supabase, loading: authLoading } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [countryCode, setCountryCode] = useState<"TG" | "BJ" | "">("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [offlineInfo, setOfflineInfo] = useState("");
  const [selectedModules, setSelectedModules] = useState<ModuleId[]>(["commerce"]);
  const [showOtherActivities, setShowOtherActivities] = useState(false);
  const pendingModuleApplied = useRef(false);

  useEffect(() => {
    const pending = applyPendingModule();
    if (pending) {
      pendingModuleApplied.current = true;
      setSelectedModules(normalizeModuleIds([pending]));
    }
  }, []);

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

  const handleNameChange = (v: string) => {
    setName(v);
    setSlug(slugify(v));
  };

  useEffect(() => {
    if (authLoading) return;

    let cancelled = false;
    const init = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;

      if (!session?.user) {
        router.replace("/login");
        return;
      }

      if (!user) {
        setLoading(false);
        return;
      }

      const existingWa = whatsappFromUser(user);
      if (existingWa) setWhatsapp(existingWa);

      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("active_modules, full_name")
          .eq("id", user.id)
          .maybeSingle();
        if (!cancelled && profile?.active_modules && !pendingModuleApplied.current) {
          const mods = normalizeModuleIds(profile.active_modules as string[]);
          if (mods.length === 1) {
            localModules.save(mods);
            setSelectedModules(mods);
            setBusinessVertical(mods[0]);
            if (mods[0] !== "commerce") setShowOtherActivities(true);
          }
        }
        if (!cancelled && profile?.full_name) {
          setName(profile.full_name);
          setSlug(slugify(profile.full_name));
        }

        const { data, error: fetchError } = await supabase
          .from("stores")
          .select("*")
          .eq("owner_id", user.id)
          .limit(1)
          .maybeSingle();
        if (fetchError) throw fetchError;

        if (cancelled) return;
        if (data) {
          localStore.save(data as Store);
          localStorage.setItem("store_name", data.name || "");
          localStorage.setItem("store_slug", data.slug || "");
          localStorage.setItem("store_setup_complete", "true");
          const pendingPlan = readPendingPlan();
          const wantsPay = readPendingPlanPay();
          if (wantsPay && pendingPlan && isPaidVitrinePlan(pendingPlan)) {
            router.replace(billingCheckoutPath(pendingPlan));
          } else {
            router.replace("/dashboard");
          }
          return;
        }
      } catch {
        if (cancelled) return;
        const localName = localStorage.getItem("store_name");
        const localSlug = localStorage.getItem("store_slug");
        if (localName && localSlug) {
          const wa = whatsappFromUser(user) || null;
          const fallbackStore: Store = {
            id: "local-store-fallback",
            owner_id: user.id,
            name: localName,
            slug: localSlug,
            description: null,
            phone: wa,
            whatsapp: wa,
            logo_url: null,
            is_public: true,
          };
          localStore.save(fallbackStore);
          setOfflineInfo("Mode hors ligne - données locales");
          const pendingPlan = readPendingPlan();
          const wantsPay = readPendingPlanPay();
          if (wantsPay && pendingPlan && isPaidVitrinePlan(pendingPlan)) {
            router.replace(billingCheckoutPath(pendingPlan));
          } else {
            router.replace("/dashboard");
          }
          return;
        }
        setOfflineInfo("Mode hors ligne - données locales");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, supabase, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (!isValidWhatsAppPhone(whatsapp)) {
      setError("Indiquez un numéro WhatsApp valide avec indicatif (ex: +228 90 00 00 00).");
      return;
    }
    const finalSlug = slug || slugify(name);
    const ownerId = user?.id || "test-user-123";
    const phone = normalizeWhatsAppPhone(whatsapp);
    const modules = normalizeModuleIds(selectedModules);
    setSubmitting(true);
    setError("");
    setOfflineInfo("");

    try {
      localModules.save(modules);
      setBusinessVertical(modules[0]);
      localStorage.setItem("store_name", name);
      localStorage.setItem("store_slug", finalSlug);
      localStorage.setItem("store_setup_complete", "true");

      const store: Store = {
        id: "local-store-test",
        owner_id: ownerId,
        name,
        slug: finalSlug,
        description: null,
        phone,
        whatsapp: phone,
        country_code: countryCode || null,
        logo_url: null,
        is_public: true,
      };
      localStore.save(store);

      if (typeof window !== "undefined") {
        const { db } = await import("@/lib/db");
        if (db) await db.store.put(store);
      }

      if (user) {
        const profileResult = await ensureUserProfile(supabase, user.id, phone);
        if (!profileResult.ok) {
          setError(profileResult.error);
          setSubmitting(false);
          return;
        }

        await supabase
          .from("profiles")
          .update({ phone })
          .eq("id", user.id);
        await supabase.auth.updateUser({
          data: { whatsapp: phone, phone },
        });

        const accessRes = await apiFetch("/api/stores", { cache: "no-store" });
        const accessData = (await accessRes.json()) as {
          success?: boolean;
          canCreateStore?: boolean;
          limits?: { maxStores: number };
          error?: string;
        };
        if (!accessRes.ok || !accessData.canCreateStore) {
          setError(
            accessData.error ||
              `Limite de boutiques atteinte (${accessData.limits?.maxStores ?? 1}). Passez au plan PRO pour en créer davantage.`
          );
          setSubmitting(false);
          return;
        }

        // Création via API (service role) : persiste store_modules + stores.modules + profiles.
        const createRes = await apiFetch("/api/stores", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            slug: finalSlug,
            phone,
            country_code: countryCode || null,
            modules,
          }),
        });
        const createData = (await createRes.json()) as {
          success?: boolean;
          store?: Store;
          modules?: string[];
          error?: string;
        };
        if (!createRes.ok || !createData.success || !createData.store) {
          setError(
            createData.error ||
              "Impossible d'enregistrer votre boutique pour le moment."
          );
          setSubmitting(false);
          return;
        }

        const savedStore = createData.store;
        localStore.save(savedStore);
        localStorage.setItem("store_slug", savedStore.slug);
        localModules.save(normalizeModuleIds(createData.modules || modules));

        await supabase
          .from("profiles")
          .upsert({ id: user.id, phone, active_modules: modules }, { onConflict: "id" });
        await supabase
          .from("stores")
          .update({ whatsapp: phone, phone })
          .eq("id", savedStore.id);

        const pendingPlan =
          readPendingPlan() ||
          String((user.user_metadata as Record<string, string> | undefined)?.pending_plan || "");
        const meta = (user.user_metadata || {}) as Record<string, string>;
        const utm = [meta.utm_source, meta.utm_medium, meta.utm_campaign]
          .filter(Boolean)
          .join(" / ");
        if (isPaidVitrinePlan(pendingPlan)) {
          trackMetaStartTrial(pendingPlan === "business" ? "business" : "pro");
        }
        void fetch("/api/merchant-alert", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: user.user_metadata?.full_name || name,
            email: user.email || "",
            whatsapp: phone,
            store: name,
            slug: savedStore.slug,
            stage: "store",
            utm,
            plan: pendingPlan || "",
          }),
        }).catch(() => undefined);
      }

      if (modules.includes("commerce")) {
        router.push("/products/add");
      } else {
        router.push(getModuleConfig(modules[0]).addPath || "/dashboard");
      }
    } catch (e) {
      const message = mapErrorToUserMessage(e, t("common.error"));
      setError(message);
      router.push("/dashboard");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-wazo-cream">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-wazo-green border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="app-shell flex min-h-screen items-center px-4 py-8">
      <div className="mx-auto w-full max-w-sm space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-wazo-green/10 text-2xl">
            🏪
          </div>
          <h1 className="text-2xl font-bold text-wazo-green">Configurez votre activité</h1>
          <p className="mt-1 text-sm text-gray-600">
            2 minutes : boutique, 1 produit, lien MoMo pour vos clients.
          </p>
        </div>
        {offlineInfo && (
          <p className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-700">
            {offlineInfo}
          </p>
        )}
        <form onSubmit={handleSubmit} className="app-card space-y-4 p-6">
          <div>
            <Label className="text-base">Nom de la boutique</Label>
            <Input
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              required
              placeholder="Ex: Boutique Awa"
              className="mt-2 h-14 text-lg"
            />
          </div>
          <div>
            <Label className="text-base">WhatsApp (obligatoire)</Label>
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              required
              placeholder="+228 90 00 00 00"
              className="mt-2 h-14 text-lg"
            />
            <p className="mt-1 text-xs text-gray-500">
              Pour les commandes clients et notre accompagnement.
            </p>
          </div>
          <div>
            <Label className="text-base" htmlFor="pilot-country">
              Pays de la boutique
            </Label>
            <select
              id="pilot-country"
              required
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value as "TG" | "BJ" | "")}
              className="mt-2 h-14 w-full rounded-lg border border-gray-200 bg-white px-3 text-base dark:border-gray-700 dark:bg-gray-900"
            >
              <option value="" disabled>Choisir un pays</option>
              <option value="TG">Togo</option>
              <option value="BJ">Bénin</option>
            </select>
            <p className="mt-1 text-xs text-gray-500">
              Cette information sert au suivi agrégé du pilote Togo–Bénin.
            </p>
          </div>
          {selectedModules.includes("commerce") ? (
          <div className="rounded-xl bg-[#075E54]/5 px-3 py-3 text-sm text-gray-700">
            <p className="font-semibold text-[#075E54]">Première action : un produit à vendre</p>
            <p className="mt-1 text-xs text-gray-600">
              Juste après, vous ajoutez la photo et le prix, puis vous envoyez le lien Mobile Money.
            </p>
          </div>
          ) : null}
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
          <details className="text-xs text-gray-500">
            <summary className="cursor-pointer font-medium">{t("setup.slug")}</summary>
            <p className="mb-1 mt-2">
              {t("setup.slugHint")}
              {slug}
            </p>
            <Input
              value={slug}
              onChange={(e) => setSlug(slugify(e.target.value))}
              required
              className="mt-1"
            />
          </details>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="h-14 w-full text-lg font-bold" disabled={submitting}>
            {submitting ? t("common.loading") : "Commencer ✅"}
          </Button>
        </form>
      </div>
    </div>
  );
}
