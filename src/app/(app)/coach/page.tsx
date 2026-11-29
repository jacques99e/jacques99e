"use client";

import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { apiFetch } from "@/lib/api-client";

interface CoachShop {
  id: string;
  name: string;
  phone: string;
  url: string;
  products: number;
  sales: number;
  sentAt: string | null;
}

export default function CoachPage() {
  const [shops, setShops] = useState<CoachShop[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const response = await apiFetch("/api/coach/shops");
      const body = (await response.json()) as { success?: boolean; error?: string; shops?: CoachShop[] };
      if (cancelled) return;
      if (!response.ok || !body.success) {
        setError(body.error || "Liste indisponible.");
        setShops([]);
        return;
      }
      setShops(body.shops || []);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function markOpened(shop: CoachShop) {
    const sentAt = new Date().toISOString();
    setShops((current) =>
      (current || []).map((row) => (row.id === shop.id ? { ...row, sentAt } : row))
    );
    void apiFetch("/api/coach/shops", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ store_id: shop.id }),
    });
  }

  return (
    <>
      <AppHeader title="Accompagnement" subtitle="WhatsApp" />
      <main className="app-page space-y-3 pb-6">
        <p className="text-sm text-gray-600">
          Le message est déjà écrit. Chaque bouton ouvre WhatsApp sur votre téléphone.
          Vous appuyez une fois sur envoyer. Le reçu doit revenir au +228 93 92 40 40.
        </p>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {shops === null ? <p className="text-sm text-gray-500">Chargement des boutiques…</p> : null}
        {shops && shops.length === 0 && !error ? (
          <p className="text-sm text-gray-500">Aucune boutique avec un numéro utilisable.</p>
        ) : null}
        {shops?.map((shop) => (
          <article key={shop.id} className="app-card space-y-2 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">{shop.name}</h2>
                <p className="text-xs text-gray-500">{shop.phone}</p>
              </div>
              <p className="text-right text-[11px] text-gray-500">
                {shop.products} produit{shop.products > 1 ? "s" : ""}
                <br />
                {shop.sales} vente{shop.sales > 1 ? "s" : ""}
              </p>
            </div>
            <a
              href={shop.url}
              target="_blank"
              rel="noreferrer"
              onClick={() => markOpened(shop)}
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#075E54] text-sm font-semibold text-white"
            >
              {shop.sentAt ? "Renvoyer sur WhatsApp" : "Envoyer sur WhatsApp"}
            </a>
            {shop.sentAt ? (
              <p className="text-[11px] text-gray-500">Déjà ouvert une fois.</p>
            ) : null}
          </article>
        ))}
      </main>
    </>
  );
}
