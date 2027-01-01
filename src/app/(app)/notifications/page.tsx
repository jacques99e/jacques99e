"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { useAlerts } from "@/hooks/useAlerts";
import { useStoreNotifications } from "@/hooks/useStoreNotifications";

export default function NotificationsPage() {
  const { summary } = useAlerts();
  const { items, unread, loading, markRead } = useStoreNotifications({ list: true });
  const [filter, setFilter] = useState<"all" | "sales" | "relances">("all");

  const visibleItems = useMemo(() => {
    const filtered = items.filter((item) => {
      if (filter === "all") return true;
      const text = `${item.title} ${item.body}`.toLowerCase();
      if (filter === "sales") return item.kind === "sale" || text.includes("vente") || text.includes("paiement");
      return item.kind !== "sale" && (
        text.includes("lien") ||
        text.includes("relance") ||
        text.includes("envoy")
      );
    });

    const seen = new Set<string>();
    return filtered.filter((item) => {
      const day = item.created_at.slice(0, 10);
      const key = `${item.title}|${item.body}|${day}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [filter, items]);

  return (
    <>
      <AppHeader title="Notifications" subtitle="Votre évolution" />
      <main className="app-page space-y-4 pb-6">
        <div className="flex items-center justify-between">
          <p className="text-xs text-gray-600">
            {unread > 0 ? `${unread} non lue(s)` : "Tout est à jour"}
          </p>
          {unread > 0 ? (
            <Button variant="outline" size="sm" onClick={() => void markRead()}>
              Tout marquer lu
            </Button>
          ) : null}
        </div>

        {summary.total > 0 ? (
          <section className="app-card space-y-2 p-4">
            <h2 className="text-sm font-semibold">À traiter maintenant</h2>
            {summary.stockAlerts > 0 ? (
              <Link href="/products" className="block text-sm text-amber-800">
                {summary.stockAlerts} alerte(s) stock
              </Link>
            ) : null}
            {summary.clientAlerts > 0 ? (
              <Link href="/clients" className="block text-sm text-amber-800">
                {summary.clientAlerts} relance(s) client
              </Link>
            ) : null}
          </section>
        ) : null}

        <div className="grid grid-cols-3 gap-2">
          {([
            ["all", "Tout"],
            ["sales", "Ventes"],
            ["relances", "Relances"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                filter === value
                  ? "bg-wazo-green text-white"
                  : "border border-gray-200 bg-white text-gray-600"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading && visibleItems.length === 0 ? (
          <div className="space-y-3" aria-label="Chargement des notifications">
            {[1, 2, 3].map((item) => (
              <div key={item} className="h-20 animate-pulse rounded-2xl bg-gray-200" />
            ))}
          </div>
        ) : null}

        {visibleItems.map((item) => (
          <div
            key={item.id}
            className={`app-card space-y-2 p-4 ${item.read_at ? "opacity-70" : ""}`}
          >
            <div className="flex items-start gap-2">
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-[#075E54]" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{item.title}</p>
                <p className="text-xs text-gray-600">{item.body}</p>
                <p className="mt-1 text-[10px] text-gray-400">
                  {new Date(item.created_at).toLocaleString("fr-FR")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {item.href ? (
                <Link
                  href={item.href}
                  onClick={() => {
                    if (!item.read_at) void markRead([item.id]);
                  }}
                  className="rounded-lg bg-wazo-green px-3 py-2 text-xs font-semibold text-white"
                >
                  Renvoyer / ouvrir
                </Link>
              ) : null}
              {!item.read_at ? (
                <button
                  type="button"
                  onClick={() => void markRead([item.id])}
                  className="rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-600"
                >
                  Marquer lu
                </button>
              ) : null}
            </div>
          </div>
        ))}

        {!loading && visibleItems.length === 0 ? (
          <p className="rounded-xl bg-white p-4 text-sm text-gray-500 shadow-sm">
            Pas encore de message. Dès que votre boutique avance (produit, vente, essai),
            ça apparaît ici — et par e-mail le lundi.
          </p>
        ) : null}

        <Link href="/settings/notifications" className="block text-center text-xs text-gray-500">
          Régler l&apos;e-mail d&apos;évolution →
        </Link>
      </main>
    </>
  );
}
