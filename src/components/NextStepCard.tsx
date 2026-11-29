"use client";

import Link from "next/link";
import { ArrowRight, Crown, Package, Share2, Sparkles, Users } from "lucide-react";
import { getPaymentLinkReturnNudge, isDay0ShareDone } from "@/lib/day0-mission";
import { isBringClientsComplete } from "@/lib/bring-clients";
import { isSafeStoreSlug } from "@/lib/utils";
import { localStore } from "@/lib/db";

type NextStep =
  | { id: "product"; title: string; hint: string; href: string; cta: string; Icon: typeof Package }
  | { id: "share"; title: string; hint: string; href: string; cta: string; Icon: typeof Share2 }
  | { id: "sale"; title: string; hint: string; href: string; cta: string; Icon: typeof Share2 }
  | { id: "clients"; title: string; hint: string; href: string; cta: string; Icon: typeof Users }
  | { id: "pro"; title: string; hint: string; href: string; cta: string; Icon: typeof Crown }
  | { id: "grow"; title: string; hint: string; href: string; cta: string; Icon: typeof Sparkles };

function resolveNextStep(
  productsCount: number,
  salesCount: number,
  storeSlug?: string,
  proUpsellHref?: string | null,
  payPending = 0,
  payOpens = 0
): NextStep {
  if (productsCount < 1) {
    return {
      id: "product",
      title: "Étape 1 — Ajoutez votre 1er produit",
      hint: "Photo, nom, prix. 2 minutes. La photo se vend toute seule.",
      href: "/products/add",
      cta: "Ajouter un produit",
      Icon: Package,
    };
  }
  if (salesCount < 1 && payOpens > 0 && payPending < 1) {
    return {
      id: "sale",
      title:
        payOpens === 1
          ? "Votre lien a été ouvert"
          : `Votre lien a été ouvert ${payOpens} fois`,
      hint: "Personne n’a payé. Renvoyez-le à un client qui peut payer maintenant.",
      href: "/products?share=1&first=1",
      cta: "Renvoyer le lien",
      Icon: Share2,
    };
  }
  if (salesCount < 1 && payPending > 0) {
    return {
      id: "sale",
      title:
        payPending === 1
          ? "Un client a commencé à payer"
          : `${payPending} clients ont commencé à payer`,
      hint: "Le paiement n’est pas fini. Renvoyez le même lien : ils n’ont plus qu’à valider.",
      href: "/products?share=1&first=1",
      cta: "Renvoyer le lien",
      Icon: Share2,
    };
  }
  if (!isDay0ShareDone() && salesCount < 1) {
    return {
      id: "share",
      title: "Étape 2 — Envoyez le lien MoMo",
      hint: "Le client paie tout seul. Vous n’ouvrez rien.",
      href: "/products?share=1&first=1",
      cta: "Envoyer le lien",
      Icon: Share2,
    };
  }
  if (salesCount < 1) {
    if (getPaymentLinkReturnNudge(salesCount) === "wait") {
      return {
        id: "sale",
        title: "C’est envoyé — revenez demain",
        hint: "Si personne n’a payé d’ici demain, renvoyez le même lien. Vous n’avez rien d’autre à faire aujourd’hui.",
        href: "/products?share=1&first=1",
        cta: "Revoir le lien",
        Icon: Share2,
      };
    }
    return {
      id: "sale",
      title: "Personne n’a encore payé",
      hint: "Renvoyez le lien Mobile Money à 3 clients. Le paiement se fait sans ouvrir la caisse.",
      href: "/products?share=1&first=1",
      cta: "Renvoyer le lien",
      Icon: Share2,
    };
  }
  if (salesCount < 3 && proUpsellHref && !isBringClientsComplete(localStore.get()?.id)) {
    return {
      id: "clients",
      title: "Étape 4 — Amenez vos clients",
      hint: "5 étapes : lien, Status WhatsApp, 10 contacts, QR, caisse.",
      href: "/clients/bring",
      cta: "Amener des clients",
      Icon: Users,
    };
  }
  if (proUpsellHref) {
    return {
      id: "pro",
      title: "Étape 4 — Passez à Wazo PRO",
      hint: "Produits illimités, analytics et 3 boutiques. 9,99 €/mois via MoMo (~6 550 FCFA).",
      href: proUpsellHref,
      cta: "Activer PRO — MoMo",
      Icon: Crown,
    };
  }
  const boutique = isSafeStoreSlug(storeSlug) ? `/boutique/${storeSlug}` : "/products?share=1";
  return {
    id: "grow",
    title: "Parcours activé — continuez",
    hint: "Ajoutez des produits, vendez, et partagez votre boutique.",
    href: boutique,
    cta: isSafeStoreSlug(storeSlug) ? "Voir ma boutique" : "Partager",
    Icon: Sparkles,
  };
}

interface NextStepCardProps {
  productsCount: number;
  salesCount: number;
  storeSlug?: string;
  proUpsellHref?: string | null;
  payPending?: number;
  payOpens?: number;
  linkShared?: boolean;
  className?: string;
}

export function NextStepCard({
  productsCount,
  salesCount,
  storeSlug,
  proUpsellHref = null,
  payPending = 0,
  payOpens = 0,
  linkShared = false,
  className = "",
}: NextStepCardProps) {
  const step = resolveNextStep(
    productsCount,
    salesCount,
    storeSlug,
    proUpsellHref,
    payPending,
    payOpens
  );
  const Icon = step.Icon;
  const activated = step.id === "grow" || step.id === "pro" || step.id === "clients";
  const shared = linkShared || isDay0ShareDone() || payOpens > 0 || salesCount >= 1;
  const opened = payOpens > 0 || payPending > 0 || salesCount >= 1;
  const paid = salesCount >= 1;
  const milestones = [
    { label: "Produit", done: productsCount >= 1 },
    { label: "Envoyé", done: shared },
    { label: "Ouvert", done: opened },
    { label: "Payé", done: paid },
  ];
  return (
    <section
      className={`rounded-3xl border p-5 shadow-sm ${
        activated
          ? "border-wazo-green/20 bg-white"
          : "border-[#FF6F00]/25 bg-gradient-to-br from-white to-[#FFF5EB]"
      } ${className}`}
    >
      {!paid ? (
        <ol className="mb-4 grid grid-cols-4 gap-1">
          {milestones.map((item) => (
            <li key={item.label} className="text-center">
              <span
                className={`mb-1 block h-1.5 w-full rounded-full ${
                  item.done ? "bg-[#075E54]" : "bg-gray-200"
                }`}
              />
              <span className={`text-[10px] font-semibold ${item.done ? "text-[#075E54]" : "text-gray-400"}`}>
                {item.label}
              </span>
            </li>
          ))}
        </ol>
      ) : null}

      <p className={`mb-3 text-[11px] font-bold uppercase tracking-wider ${activated ? "text-wazo-green" : "text-[#FF6F00]"}`}>
        {activated
          ? step.id === "pro"
            ? "Monétisation"
            : step.id === "clients"
              ? "Clients"
              : "Aujourd'hui"
          : "Prochaine action"}
      </p>

      <div className="flex items-start gap-3">
        <span
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
            activated ? "bg-wazo-green/10 text-wazo-green" : "bg-[#FF6F00]/15 text-[#FF6F00]"
          }`}
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-extrabold leading-snug text-gray-900">{step.title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-gray-600">{step.hint}</p>
          <Link
            href={step.href}
            className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-bold text-white shadow-md transition active:scale-[0.98] ${
              step.id === "pro"
                ? "bg-[#075E54] hover:brightness-105"
                : activated
                  ? "bg-wazo-green hover:brightness-105"
                  : "bg-[#FF6F00] hover:brightness-105"
            }`}
          >
            {step.cta}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
