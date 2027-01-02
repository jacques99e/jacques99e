"use client";

import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useI18n } from "@/contexts/I18nContext";
import { localStore } from "@/lib/db";
import { supabase } from "@/lib/supabase/client";
import type { Message } from "@/types";

export default function MessagesPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const store = localStore.get();
  const storeId = store?.id ?? null;
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const roomId = storeId ? `store-${storeId}` : "general";

  useEffect(() => {
    if (!storeId) {
      setError("Boutique indisponible. Recharge la page.");
      return;
    }

    let cancelled = false;
    let timedOut = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const load = async () => {
      setLoading(true);
      setError("");
      try {
        timeoutId = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, 8000);
        const { data, error: loadError } = await supabase
          .from("messages")
          .select("*")
          .eq("room_id", roomId)
          .order("created_at", { ascending: true })
          .limit(50)
          .abortSignal(controller.signal);
        if (cancelled) return;
        if (timedOut) {
          setError("Chargement trop long. Vérifiez votre connexion puis réessayez.");
        } else if (loadError) {
          console.error("Failed to load store messages.", loadError);
          setError(
            loadError.code === "42501"
              ? "Accès refusé à la messagerie. Rechargez la page puis réessayez."
              : "Impossible de charger les messages pour le moment."
          );
        } else if (data) {
          setMessages(data);
        }
      } catch {
        if (!cancelled) {
          setError(
            timedOut
              ? "Chargement trop long. Vérifiez votre connexion puis réessayez."
              : "Impossible de charger les messages pour le moment."
          );
        }
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        if (!cancelled) setLoading(false);
      }
    };
    void load();

    const channel = supabase
      .channel(`messages:${roomId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${roomId}` },
        (payload) =>
          setMessages((prev) => {
            const next = payload.new as Message;
            if (prev.some((item) => item.id === next.id)) return prev;
            return [...prev, next];
          })
      )
      .subscribe();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      controller.abort();
      void supabase.removeChannel(channel);
    };
  }, [storeId, roomId, retryTick]);

  const send = async () => {
    if (!body.trim() || !store) return;
    setSending(true);
    setError("");
    const { data, error: insertError } = await supabase
      .from("messages")
      .insert({
        store_id: store.id,
        room_id: roomId,
        sender_id: user?.id,
        sender_name: user?.phone || "Moi",
        body: body.trim(),
      })
      .select()
      .single();
    if (insertError) {
      setError("Envoi impossible. Verifie la connexion puis reessaie.");
      setSending(false);
      return;
    }
    if (data) {
      setMessages((prev) => {
        if (prev.some((item) => item.id === data.id)) return prev;
        return [...prev, data];
      });
      setBody("");
    }
    setSending(false);
  };

  return (
    <>
      <AppHeader title={t("nav.messages")} />
      <main className="app-page flex min-h-[calc(100dvh-4rem)] flex-col gap-3 pb-32">
        <div className="flex-1 space-y-2 min-h-[50vh]">
          {loading ? (
            <div className="space-y-3" aria-label="Chargement des messages">
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className={`h-14 max-w-[70%] animate-pulse rounded-2xl bg-gray-200 ${
                    item % 2 ? "" : "ml-auto"
                  }`}
                />
              ))}
            </div>
          ) : null}
          {error ? (
            <div className="rounded-xl border border-red-100 bg-red-50 p-3 text-xs text-red-700">
              <p>{error}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => setRetryTick((tick) => tick + 1)}
              >
                Réessayer
              </Button>
            </div>
          ) : null}
          {!loading && messages.length === 0 ? (
            <p className="rounded-xl bg-white p-3 text-xs text-gray-500 dark:bg-gray-800">
              Aucun message pour le moment.
            </p>
          ) : null}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                m.sender_id === user?.id
                  ? "ml-auto bg-wazo-green text-white"
                  : "bg-white dark:bg-gray-800"
              }`}
            >
              <p className="text-[10px] opacity-70">{m.sender_name}</p>
              <p>{m.body}</p>
            </div>
          ))}
        </div>
        <div
          className="fixed bottom-0 left-0 right-0 z-50 border-t bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] dark:bg-gray-900"
        >
          <div className="mx-auto flex max-w-lg gap-2">
            <Input value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("messages.placeholder")} />
            <Button onClick={send} disabled={sending || !body.trim()}>
              {sending ? "Envoi..." : t("messages.send")}
            </Button>
          </div>
        </div>
      </main>
    </>
  );
}
