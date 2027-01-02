"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Store, AlertCircle, BarChart3, Blocks, ChevronDown } from "lucide-react";
import { getOrderedActiveModules, MODULES } from "@/lib/modules/config";
import { useI18n } from "@/contexts/I18nContext";
import { useModuleLabelFn } from "@/hooks/useModuleLabel";
import { AppHeader } from "@/components/AppHeader";
import { DashboardHero } from "@/components/DashboardHero";
import { HolidayGreetingCard } from "@/components/HolidayGreetingCard";
import { EngagementHub } from "@/components/EngagementHub";
import { ModuleQuickActions } from "@/components/ModuleQuickActions";
import { TodayPulse } from "@/components/TodayPulse";
import { DailyActionsCard } from "@/components/DailyActionsCard";
import { NextStepCard } from "@/components/NextStepCard";
import { ModuleDashboardStats } from "@/components/ModuleDashboardStats";
import { StatCard } from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { getTrialDaysLeft, isBillingUsable, isPaidSubscriber, normalizeBillingStatus, planAllowsAnalytics, type BillingSubscription } from "@/lib/billing";
import { billingDashboardHref, billingPayHref, BILLING_MANAGE_HREF } from "@/lib/billing-checkout";
import { vitrinePlanByBillingId } from "@/lib/vitrine-plans";
import { apiFetch } from "@/lib/api-client";
import { trackMetaStartTrial } from "@/lib/meta-pixel";
import { formatCurrency } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { useAlerts } from "@/hooks/useAlerts";
import { useModule } from "@/hooks/useModule";
import { notifyAlertsChanged } from "@/lib/alerts";
import { getLowStockThreshold } from "@/lib/business-settings";
import {
  ONBOARDING_VERTICAL_ORDER,
  type BusinessVertical,
  getBusinessVertical,
  getOnboardingProgress,
  inferVerticalFromModules,
  setBusinessVertical,
  setTaskDone,
  taskLabelKey,
  verticalLabelKey,
} from "@/lib/onboarding";
import { downloadWeeklyReportPdf } from "@/lib/weekly-report";
import { refreshSalesFromCloud } from "@/lib/cloud-sync";
import { isCoachOperator } from "@/lib/merchant-coach";
import { paylinkOpenCount } from "@/lib/paylink-opens";
import { localStore } from "@/lib/db";
import { readLocalProducts } from "@/lib/local-products";
import { getProducts } from "@/lib/products";
import { readLocalSales } from "@/lib/local-sales";
import type { HolidayCountryCode } from "@/lib/holiday-greetings";

interface LocalProduct {
  id: string;
  name: string;
  stock?: number;
  stock_quantity?: number;
}

interface LocalSaleItem {
  name?: string;
  product_name?: string;
  quantity: number;
}

interface LocalSale {
  id: string;
  items: LocalSaleItem[];
  total?: number;
  total_amount?: number;
  date?: string;
  created_at?: string;
}

interface LocalClient {
  id: string;
  nextFollowUp: string | null;
}

export default function DashboardPage() {
  const router = useRouter();
  const { t, lang } = useI18n();
  const dateLocale = lang === "fr" ? "fr-FR" : lang === "en" ? "en-US" : lang;
  const moduleLabel = useModuleLabelFn();
  const { user, supabase } = useAuth();
  const cachedStore = localStore.get();
  const { modules: activeModules, primaryModule } = useModule(cachedStore?.id);
  const dashboardModules = getOrderedActiveModules(activeModules);
  const hasCommerce = activeModules.includes("commerce");
  const statsModules = hasCommerce
    ? activeModules.filter((m) => m !== "commerce")
    : activeModules;
  const visibleVerticals = ONBOARDING_VERTICAL_ORDER.filter((v) => activeModules.includes(v));
  const { summary: alerts } = useAlerts();
  const [storeName, setStoreName] = useState("");
  const [storeCountryCode, setStoreCountryCode] = useState<HolidayCountryCode | null>(
    () => cachedStore?.country_code ?? null,
  );
  const [offlineInfo, setOfflineInfo] = useState("");
  const [todayTotal, setTodayTotal] = useState(0);
  const [todaySalesCount, setTodaySalesCount] = useState(0);
  const [salesCount, setSalesCount] = useState(0);
  const [totalStock, setTotalStock] = useState(0);
  const [differentProductsCount, setDifferentProductsCount] = useState(0);
  const [outOfStockCount, setOutOfStockCount] = useState(0);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [lowStockProducts, setLowStockProducts] = useState<Array<{ id: string; name: string; stock: number }>>([]);
  const [weekTotal, setWeekTotal] = useState(0);
  const [weekSalesCount, setWeekSalesCount] = useState(0);
  const [avgBasket, setAvgBasket] = useState(0);
  const [latestSales, setLatestSales] = useState<LocalSale[]>([]);
  const [popularProducts, setPopularProducts] = useState<Array<{ name: string; sold: number }>>([]);
  const [productsCount, setProductsCount] = useState(0);
  const [payPending, setPayPending] = useState(0);
  const [payOpens, setPayOpens] = useState(0);
  const [linkShared, setLinkShared] = useState(false);
  const greeting = storeName || t("dashboard.myStore");
  const [businessVertical, setBusinessVerticalState] = useState<BusinessVertical>(() =>
    getBusinessVertical()
  );
  const [onboardingTick, setOnboardingTick] = useState(0);
  const [billing, setBilling] = useState<BillingSubscription | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const onboarding = getOnboardingProgress(businessVertical);
  const billingStatus = billing ? normalizeBillingStatus(billing) : null;
  const trialDaysLeft = billing ? getTrialDaysLeft(billing) : 0;
  const billingNeedsAttention =
    billingStatus === "expired" || (billingStatus === "trial" && trialDaysLeft <= 3);
  const showTrialInfo = billingStatus === "trial" && trialDaysLeft > 3;

  useEffect(() => {
    if (!activeModules.length) return;
    const inferred = inferVerticalFromModules(activeModules);
    const current = getBusinessVertical();
    if (!activeModules.includes(current)) {
      setBusinessVertical(inferred);
      setBusinessVerticalState(inferred);
    }
  }, [activeModules]);

  useEffect(() => {
    let cancelled = false;
    const initStore = async () => {
      if (!user) return;
      try {
        const { data, error } = await supabase
          .from("stores")
          .select("*")
          .eq("owner_id", user.id)
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (cancelled) return;
        if (!data) {
          const cached = localStore.get();
          const localName = localStorage.getItem("store_name");
          if (cached || localName?.trim() || !navigator.onLine) {
            setStoreName(cached?.name || localName || t("dashboard.defaultStore"));
            setStoreCountryCode(cached?.country_code ?? null);
            if (!navigator.onLine) setOfflineInfo(t("dashboard.offlineLocal"));
            return;
          }
          router.replace("/setup");
          return;
        }
        setStoreName(data.name || t("dashboard.defaultStore"));
        setStoreCountryCode(data.country_code ?? null);
        try {
          const [pendingPay, paidPay] = await Promise.all([
            supabase
              .from("sale_payments")
              .select("id", { count: "exact", head: true })
              .eq("store_id", data.id)
              .eq("status", "pending"),
            supabase
              .from("sale_payments")
              .select("id", { count: "exact", head: true })
              .eq("store_id", data.id)
              .eq("status", "succeeded"),
          ]);
          const opens = await supabase
            .from("store_notifications")
            .select("dedup_key, body")
            .eq("store_id", data.id)
            .in("dedup_key", ["paylink_opens", "paylink_shared"]);
          if (!cancelled && !opens.error) {
            const rows = opens.data || [];
            const openRow = rows.find((row) => row.dedup_key === "paylink_opens");
            setPayOpens(paylinkOpenCount(openRow?.body));
            setLinkShared(rows.some((row) => row.dedup_key === "paylink_shared"));
          }
          if (!cancelled && !pendingPay.error && !paidPay.error) {
            setPayPending(pendingPay.count ?? 0);
          }
        } catch {
          // Le tableau de bord reste utilisable sans le détail des paiements.
        }
        localStorage.setItem("store_name", data.name || "");
        localStorage.setItem("store_slug", data.slug || "");
        localStorage.setItem("store_setup_complete", "true");
        localStore.save(data);
        try {
          const catalog = await getProducts(data.id);
          if (!cancelled) setProductsCount(catalog.length);
        } catch {
          if (!cancelled) setProductsCount(readLocalProducts().length);
        }
      } catch {
        if (cancelled) return;
        const localName = localStorage.getItem("store_name");
        if (localName?.trim()) {
          setStoreName(localName);
        }
        setOfflineInfo(t("dashboard.offlineLocal"));
      }
    };
    void initStore();

    const products = readLocalProducts();
    const storeId = localStore.get()?.id;
    const sales = readLocalSales(storeId || undefined) as LocalSale[];
    setSalesCount(sales.length);
    setProductsCount((current) => Math.max(current, products.length));
    const clientsRaw = localStorage.getItem(
      storeId ? `wazo_clients_${storeId}` : "wazo_clients"
    );
    void (clientsRaw ? (JSON.parse(clientsRaw) as LocalClient[]) : []);

    const getStock = (p: LocalProduct) => p.stock ?? p.stock_quantity ?? 0;
    const getSaleDate = (s: LocalSale) => s.date || s.created_at || "";
    const getSaleTotal = (s: LocalSale) => Number(s.total ?? s.total_amount ?? 0);

    const today = new Date().toISOString().slice(0, 10);
    const salesToday = sales.filter((sale) => getSaleDate(sale).slice(0, 10) === today);
    setTodaySalesCount(salesToday.length);
    setTodayTotal(salesToday.reduce((sum, sale) => sum + getSaleTotal(sale), 0));

    const todayDate = new Date();
    const weekStart = new Date(todayDate);
    weekStart.setDate(todayDate.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);
    const weeklySales = sales.filter((sale) => {
      const raw = getSaleDate(sale);
      if (!raw) return false;
      const d = new Date(raw);
      return !Number.isNaN(d.getTime()) && d >= weekStart && d <= todayDate;
    });
    const weeklyTotal = weeklySales.reduce((sum, sale) => sum + getSaleTotal(sale), 0);
    setWeekTotal(weeklyTotal);
    setWeekSalesCount(weeklySales.length);
    setAvgBasket(weeklySales.length > 0 ? weeklyTotal / weeklySales.length : 0);

    setDifferentProductsCount(products.length);
    setTotalStock(products.reduce((sum, product) => sum + getStock(product), 0));
    setOutOfStockCount(products.filter((product) => getStock(product) <= 0).length);
    const stockThreshold = getLowStockThreshold();
    const lowStock = products
      .map((product) => ({ id: product.id, name: product.name, stock: getStock(product) }))
      .filter((product) => product.stock > 0 && product.stock <= stockThreshold)
      .sort((a, b) => a.stock - b.stock);
    setLowStockCount(lowStock.length);
    setLowStockProducts(lowStock.slice(0, 5));

    const sortedLatest = [...sales].sort((a, b) => {
      return new Date(getSaleDate(b)).getTime() - new Date(getSaleDate(a)).getTime();
    });
    setLatestSales(sortedLatest.slice(0, 5));

    const soldByProduct = new Map<string, number>();
    sales.forEach((sale) => {
      (sale.items || []).forEach((item) => {
        const name = item.name || item.product_name || t("common.product");
        const qty = Number(item.quantity || 0);
        soldByProduct.set(name, (soldByProduct.get(name) || 0) + qty);
      });
    });
    const topProducts = [...soldByProduct.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, sold]) => ({ name, sold }));
    setPopularProducts(topProducts);

    if (storeId && navigator.onLine) {
      void refreshSalesFromCloud(storeId).then(() => {
        if (cancelled) return;
        const fresh = readLocalSales(storeId) as LocalSale[];
        setSalesCount(fresh.length);
        const todayFresh = fresh.filter((sale) => getSaleDate(sale).slice(0, 10) === today);
        setTodaySalesCount(todayFresh.length);
        setTodayTotal(todayFresh.reduce((sum, sale) => sum + getSaleTotal(sale), 0));
        const weeklyFresh = fresh.filter((sale) => {
          const raw = getSaleDate(sale);
          if (!raw) return false;
          const d = new Date(raw);
          return !Number.isNaN(d.getTime()) && d >= weekStart && d <= todayDate;
        });
        const weeklyFreshTotal = weeklyFresh.reduce((sum, sale) => sum + getSaleTotal(sale), 0);
        setWeekTotal(weeklyFreshTotal);
        setWeekSalesCount(weeklyFresh.length);
        setAvgBasket(weeklyFresh.length > 0 ? weeklyFreshTotal / weeklyFresh.length : 0);
        const sortedFresh = [...fresh].sort(
          (a, b) => new Date(getSaleDate(b)).getTime() - new Date(getSaleDate(a)).getTime()
        );
        setLatestSales(sortedFresh.slice(0, 5));
      });
    }

    notifyAlertsChanged();

    const loadBilling = async () => {
      try {
        const response = await apiFetch("/api/billing/subscription", { cache: "no-store" });
        const data = (await response.json()) as {
          success: boolean;
          subscription?: BillingSubscription;
        };
        if (response.ok && data.success && data.subscription) {
          setBilling(data.subscription);
          const status = normalizeBillingStatus(data.subscription);
          if (
            status === "trial" &&
            (data.subscription.plan === "pro" || data.subscription.plan === "business") &&
            typeof window !== "undefined"
          ) {
            const key = "wazo_start_trial_pixel";
            if (!sessionStorage.getItem(key)) {
              sessionStorage.setItem(key, "1");
              trackMetaStartTrial(data.subscription.plan === "business" ? "business" : "pro");
            }
          }
        }
      } catch {
        // Dashboard continues in local/offline mode.
      }
    };
    void loadBilling();
    return () => {
      cancelled = true;
    };
  }, [user, supabase, router, t]);

  const selectVertical = (vertical: BusinessVertical) => {
    setBusinessVertical(vertical);
    setBusinessVerticalState(vertical);
    setOnboardingTick((n) => n + 1);
  };

  const toggleTask = (taskId: string, done: boolean) => {
    setTaskDone(taskId, done);
    setOnboardingTick((n) => n + 1);
  };

  const doneCount = onboarding.done;
  const isActivated = productsCount >= 1 && salesCount >= 1;
  const proUpsellHref =
    isActivated && billing && billingNeedsAttention ? billingPayHref("pro") : null;

  return (
    <>
      <AppHeader title={greeting} subtitle={t("dashboard.subtitle")} />
      <main className="app-page animate-fade-in pb-6">
        {hasCommerce ? (
          <NextStepCard
            productsCount={productsCount}
            salesCount={salesCount}
            storeSlug={cachedStore?.slug}
            proUpsellHref={proUpsellHref}
            payPending={payPending}
            payOpens={payOpens}
            linkShared={linkShared}
          />
        ) : null}

        {isActivated ? (
          <DashboardHero
            storeName={greeting}
            activeModules={activeModules}
            primaryModule={primaryModule}
            todayTotal={todayTotal}
            todaySalesCount={todaySalesCount}
          />
        ) : hasCommerce ? null : (
          <DashboardHero
            storeName={greeting}
            activeModules={activeModules}
            primaryModule={primaryModule}
            todayTotal={todayTotal}
            todaySalesCount={todaySalesCount}
          />
        )}

        <HolidayGreetingCard countryCode={storeCountryCode} />

        {offlineInfo ? (
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-700">{offlineInfo}</p>
        ) : null}
        {hasCommerce && isActivated ? (
          <DailyActionsCard storeName={storeName || greeting} limit={1} />
        ) : !hasCommerce ? (
          <ModuleQuickActions activeModules={activeModules} />
        ) : null}
        {(hasCommerce && alerts.total > 0) ? (
          <section className="rounded-2xl border border-red-200 bg-red-50 p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-red-800">
              {t("dashboard.alerts.title")} ({alerts.total})
            </h2>
            <ul className="mt-2 space-y-1 text-xs text-red-700">
              {alerts.stockAlerts > 0 ? (
                <li>
                  {t("dashboard.alerts.stock", {
                    out: alerts.outOfStock,
                    low: alerts.lowStock,
                  })}
                </li>
              ) : null}
              {alerts.clientAlerts > 0 ? (
                <li>
                  {t("dashboard.alerts.clients", {
                    today: alerts.followUpsToday,
                    overdue: alerts.followUpsOverdue,
                  })}
                </li>
              ) : null}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              {alerts.stockAlerts > 0 ? (
                <Link href="/products" className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-red-800">
                  {t("dashboard.alerts.manageStock")}
                </Link>
              ) : null}
              {alerts.clientAlerts > 0 ? (
                <Link href="/clients" className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-red-800">
                  {t("dashboard.alerts.manageFollowups")}
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}
        {isActivated && showTrialInfo ? (
          <section className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-800 shadow-sm">
            <p className="font-semibold">
              {t("dashboard.billing.label")}: {vitrinePlanByBillingId(billing!.plan).title}
            </p>
            <p>{t("dashboard.billing.trial", { days: trialDaysLeft })}</p>
            <Link
              href="/products/add"
              className="mt-2 inline-block rounded-lg bg-[#075E54] px-3 py-1.5 text-xs font-semibold text-white no-underline hover:opacity-90"
            >
              {t("dashboard.billing.continueTrial")}
            </Link>
          </section>
        ) : null}
        {isActivated && billing && billingNeedsAttention ? (
          <section
            className={`rounded-2xl p-3 text-xs shadow-sm ${
              billingStatus === "expired"
                ? "bg-red-50 text-red-700"
                : "bg-amber-50 text-amber-700"
            }`}
          >
            <p className="font-semibold">
              {t("dashboard.billing.label")}: {vitrinePlanByBillingId(billing.plan).title}
            </p>
            <p>
              {billingStatus === "expired"
                ? t("dashboard.billing.expired")
                : t("dashboard.billing.trialEnding", { days: trialDaysLeft })}
            </p>
            <Link
              href={billingPayHref("pro")}
              className="mt-2 inline-block rounded-lg bg-[#FF6F00] px-3 py-1.5 text-xs font-semibold text-white no-underline hover:opacity-90"
            >
              {t("dashboard.billing.payPro")}
            </Link>
          </section>
        ) : null}

        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className="flex w-full items-center justify-between rounded-2xl border border-wazo-green/15 bg-white/80 px-4 py-3 text-left text-sm font-semibold text-wazo-green shadow-sm transition hover:border-wazo-green/30"
        >
          <span>{showMore ? "Masquer le détail" : "Voir analyses et modules"}</span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-wazo-green/70 transition-transform ${showMore ? "rotate-180" : ""}`}
          />
        </button>

        {showMore ? (
        <div className="space-y-4 animate-fade-in">
        <EngagementHub
          storeId={cachedStore?.id}
          storeName={storeName}
          activeModules={activeModules}
        />
        <TodayPulse
          storeId={cachedStore?.id}
          activeModules={activeModules}
          todaySalesCount={todaySalesCount}
          todaySalesTotal={todayTotal}
        />
        {hasCommerce ? (
          <ModuleQuickActions activeModules={activeModules} />
        ) : null}
        {isActivated && billing && !billingNeedsAttention ? (
          <section className="rounded-2xl bg-green-50 p-3 text-xs text-green-700 shadow-sm">
            <p className="font-semibold">
              {t("dashboard.billing.label")}: {vitrinePlanByBillingId(billing.plan).title}
            </p>
            <p>
              {t("dashboard.billing.active", {
                plan: vitrinePlanByBillingId(billing.plan).title,
                date: billing.current_period_end ?? "-",
              })}
            </p>
            <Link
              href={billingDashboardHref(billing)}
              className="mt-2 inline-block rounded-lg bg-[#FF6F00] px-3 py-1.5 text-xs font-semibold text-white no-underline hover:opacity-90"
            >
              {billing.plan !== "starter"
                ? t("dashboard.billing.manageActive")
                : t("dashboard.billing.payPro")}
            </Link>
          </section>
        ) : null}
        {!isActivated ? (
        <section className="rounded-2xl bg-white p-4 shadow-sm" key={onboardingTick}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-700">{t("onboarding.title")}</h2>
            <span className="text-xs font-semibold text-[#075E54]">
              {doneCount}/{onboarding.total}
            </span>
          </div>
          <p className="mb-2 text-xs text-gray-500">
            {visibleVerticals.length > 1
              ? t("onboarding.pickVertical")
              : t("onboarding.yourPath")}
          </p>
          {visibleVerticals.length > 1 ? (
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {visibleVerticals.map((vertical) => (
              <button
                key={vertical}
                type="button"
                onClick={() => selectVertical(vertical)}
                className={`rounded-lg px-2 py-2 text-[11px] font-medium leading-tight ${
                  businessVertical === vertical
                    ? "bg-[#075E54] text-white"
                    : "bg-gray-100 text-gray-700"
                }`}
              >
                {t(verticalLabelKey(vertical))}
              </button>
            ))}
          </div>
          ) : null}
          <div className="space-y-2 text-xs">
            {onboarding.tasks.map((task) => (
              <label key={task.id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(onboarding.progress[task.id])}
                  onChange={(e) => toggleTask(task.id, e.target.checked)}
                />
                <span>
                  <Link href={task.href} className="font-medium text-[#075E54] underline">
                    {t(taskLabelKey(task.id))}
                  </Link>
                </span>
              </label>
            ))}
            </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {hasCommerce ? (
              <>
                <Link href="/clients" className="rounded-lg bg-gray-50 px-3 py-2 text-xs hover:bg-gray-100">
                  {t("onboarding.openCrm")}
                </Link>
                {!isPaidSubscriber(billing) ? (
                <Link href="/clients/bring" className="rounded-lg bg-gray-50 px-3 py-2 text-xs hover:bg-gray-100">
                  Amener des clients
                </Link>
                ) : null}
              </>
            ) : null}
            <Link href="/help" className="rounded-lg bg-gray-50 px-3 py-2 text-xs hover:bg-gray-100">
              {t("onboarding.helpCenter")}
            </Link>
            {isCoachOperator(user?.email) ? (
              <Link href="/coach" className="rounded-lg bg-[#075E54]/10 px-3 py-2 text-xs font-medium text-[#075E54] hover:bg-[#075E54]/15">
                Accompagnement WhatsApp
              </Link>
            ) : null}
            {isActivated ? (
            <Link
              href={BILLING_MANAGE_HREF}
              className="rounded-lg bg-gray-50 px-3 py-2 text-xs hover:bg-gray-100"
            >
              {t("onboarding.billing")}
            </Link>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto py-2 text-xs"
              disabled={reportLoading}
              onClick={() => {
                if (
                  billing &&
                  (!isBillingUsable(billing) || !planAllowsAnalytics(billing.plan))
                ) {
                  router.push("/billing?plan=pro");
                  return;
                }
                setReportLoading(true);
                void downloadWeeklyReportPdf(storeName).finally(() => setReportLoading(false));
              }}
            >
              {reportLoading ? t("onboarding.weeklyReportLoading") : t("onboarding.weeklyReport")}
            </Button>
          </div>
        </section>
        ) : null}
        {hasCommerce ? (
          <>
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <StatCard
                icon={Store}
                label={t("dashboard.stats.totalStock")}
                value={String(totalStock)}
                hint={t("dashboard.stats.productsHint", { count: differentProductsCount })}
              />
              <StatCard
                icon={BarChart3}
                label={t("dashboard.stats.last7days")}
                value={formatCurrency(weekTotal)}
                hint={t("dashboard.stats.salesHint", {
                  count: weekSalesCount,
                  avg: formatCurrency(avgBasket),
                })}
                accent="sky"
              />

              <div className="app-card p-4 sm:col-span-2">
            <div className="mb-2 flex items-center gap-2 text-gray-600">
              <AlertCircle className="h-4 w-4 text-red-500" />
                  <span className="text-sm font-semibold">{t("dashboard.commerce.outOfStock")}</span>
            </div>
            <div className="flex items-center gap-2">
              <p className="text-2xl font-bold text-[#075E54]">{outOfStockCount}</p>
              {outOfStockCount > 0 && <span className="h-2.5 w-2.5 rounded-full bg-red-500" />}
            </div>
                <p className="mt-1 text-xs text-gray-500">
                  {t("dashboard.commerce.lowStockDetail", {
                    count: lowStockCount,
                    threshold: getLowStockThreshold(),
                  })}
                </p>
                {lowStockProducts.length > 0 ? (
                  <ul className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
                    {lowStockProducts.map((p) => (
                      <li key={p.id} className="flex items-center justify-between">
                        <span>{p.name}</span>
                        <span className="font-semibold">
                          {t("dashboard.commerce.remaining", { stock: p.stock })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Link
                  href="/products"
                  className="mt-2 inline-block rounded-lg bg-gray-50 px-3 py-2 text-xs hover:bg-gray-100"
                >
                  {t("dashboard.commerce.restock")}
                </Link>
          </div>
        </section>

        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-gray-700">
            <BarChart3 className="h-4 w-4 text-[#075E54]" />
                <h2 className="text-sm font-semibold">{t("dashboard.commerce.latestSales")}</h2>
          </div>
          {latestSales.length === 0 ? (
                <p className="text-sm text-gray-500">{t("dashboard.commerce.noSales")}</p>
          ) : (
            <ul className="space-y-2">
              {latestSales.map((sale) => {
                const saleDate = sale.date || sale.created_at || "";
                const saleItemsCount = (sale.items || []).reduce(
                  (sum, item) => sum + Number(item.quantity || 0),
                  0
                );
                const amount = Number(sale.total ?? sale.total_amount ?? 0);
                return (
                  <li key={sale.id} className="flex items-center justify-between rounded-xl bg-gray-50 p-3">
                    <div>
                      <p className="text-xs text-gray-500">
                        {saleDate
                              ? new Date(saleDate).toLocaleString(dateLocale)
                              : t("dashboard.commerce.unknownDate")}
                          </p>
                          <p className="text-sm font-medium">
                            {t("dashboard.commerce.items", { count: saleItemsCount })}
                          </p>
                    </div>
                    <p className="text-sm font-bold text-[#075E54]">{formatCurrency(amount)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-2xl bg-white p-4 shadow-sm">
              <h2 className="mb-3 text-sm font-semibold text-gray-700">{t("dashboard.commerce.popular")}</h2>
          {popularProducts.length === 0 ? (
                <p className="text-sm text-gray-500">{t("dashboard.commerce.noPopular")}</p>
          ) : (
            <ul className="space-y-2">
              {popularProducts.map((product) => (
                <li key={product.name} className="flex items-center justify-between rounded-xl bg-gray-50 p-3">
                  <span className="text-sm font-medium">{product.name}</span>
                      <span className="text-xs font-semibold text-[#075E54]">
                        {t("dashboard.commerce.sold", { count: product.sold })}
                      </span>
                </li>
              ))}
            </ul>
          )}
        </section>
          </>
        ) : null}

        {statsModules.length > 0 && cachedStore ? (
          <ModuleDashboardStats storeId={cachedStore.id} modules={statsModules} />
        ) : null}

        <section className="app-card p-4">
          <h2 className="mb-3 text-sm font-bold text-gray-800">{t("dashboard.modulesTitle")}</h2>
          <div className="grid grid-cols-3 gap-2.5 text-xs">
            {dashboardModules.map((moduleId) => {
              const config = MODULES[moduleId];
              const Icon = config.icon;
              return (
                <Link
                  key={moduleId}
                  href={config.path}
                  className="group flex flex-col items-center gap-2 rounded-2xl border border-gray-100 bg-gradient-to-b from-white to-gray-50/80 p-3 text-center transition hover:border-wazo-green/25 hover:shadow-wazo"
                >
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm ${config.color}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-medium leading-tight text-gray-700 group-hover:text-wazo-green">
                    {moduleLabel(moduleId)}
                  </span>
                </Link>
              );
            })}
            <Link
              href="/modules"
              className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-200 p-3 text-center text-gray-400 transition hover:border-wazo-green/30 hover:text-wazo-green"
              title={t("dashboard.manageModules")}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-100">
                <Blocks className="h-5 w-5" />
              </div>
              <span className="font-medium">{t("dashboard.more")}</span>
            </Link>
          </div>
        </section>

        {dashboardModules.length > 0 ? (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold text-gray-700">{t("dashboard.quickActions")}</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {dashboardModules.map((moduleId) => {
              const mod = MODULES[moduleId];
              const to = mod.addPath ?? mod.path;
              return (
                <Link
                  key={moduleId}
                  href={to}
                  className="rounded-xl border border-[#075E54]/20 bg-[#075E54]/5 px-3 py-2 text-sm font-medium text-[#075E54] transition hover:bg-[#075E54]/10"
                >
                  {moduleLabel(moduleId)}: {t("dashboard.create")}
            </Link>
              );
            })}
          </div>
        </section>
        ) : null}
        </div>
        ) : null}
      </main>
    </>
  );
}
