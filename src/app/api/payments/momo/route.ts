import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;
import { checkStoreAccess, requireAuthContext } from "@/lib/api-auth";
import { type BillingPlanId } from "@/lib/billing";
import { parseCinetPayCheckoutResponse } from "@/lib/cinetpay-checkout";
import {
  paydunyaCheckoutUrl,
  paydunyaProviderMessage,
  paydunyaTroubleshootingHint,
} from "@/lib/paydunya-checkout";
import {
  getPaymentMode,
  getPaydunyaCheckoutCreateUrl,
  hasPaydunyaCredentials,
  payloadWithInvoiceToken,
  validatePaydunyaKeys,
} from "@/lib/paydunya";
import { createServiceSupabase } from "@/lib/supabase/server";
import { paymentFcfaForPlan } from "@/lib/vitrine-plans";

/**
 * Simulates mobile money payment via PayDunya / CinetPay.
 * Set PAYMENT_API_KEY and PAYMENT_PROVIDER in .env for production.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuthContext();
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const { method, phone, store_id, plan } = body as {
      method: string;
      phone?: string;
      store_id?: string;
      plan?: BillingPlanId;
    };

    if (!method || typeof method !== "string") {
      return NextResponse.json({ success: false, error: "Methode de paiement invalide." }, { status: 400 });
    }
    if (!plan || !["pro", "business"].includes(plan)) {
      return NextResponse.json({ success: false, error: "Plan d'abonnement invalide." }, { status: 400 });
    }
    const amount = paymentFcfaForPlan(plan);
    if (amount <= 0) {
      return NextResponse.json({ success: false, error: "Montant invalide." }, { status: 400 });
    }

    const { data: ownedStore } = await auth.serviceSupabase
      .from("stores")
      .select("id")
      .eq("owner_id", auth.userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    const resolvedStoreId = store_id ?? ownedStore?.id;
    if (!resolvedStoreId) {
      return NextResponse.json(
        { success: false, error: "Aucune boutique associee a ce compte." },
        { status: 404 }
      );
    }
    const access = await checkStoreAccess(auth.serviceSupabase, auth.userId, resolvedStoreId, "write");
    if (!access.ok) {
      return NextResponse.json(
        { success: false, error: access.error ?? "Acces refuse." },
        { status: access.status ?? 403 }
      );
    }

    const billingDb = await createServiceSupabase();
    const provider = process.env.PAYMENT_PROVIDER || "paydunya";
    const apiKey = process.env.PAYMENT_API_KEY;
    const mode = getPaymentMode();
    const transactionId = `WAZO-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();

    const { error: paymentInsertError } = await billingDb.from("billing_payments").insert({
      store_id: resolvedStoreId,
      user_id: auth.userId,
      plan,
      amount,
      currency: "XOF",
      method,
      provider,
      provider_tx_id: transactionId,
      status: "pending",
      payload: { phone: phone || null, source: "app" },
      updated_at: now,
    });
    if (paymentInsertError) {
      const raw = paymentInsertError.message ?? "";
      const missingTable =
        raw.includes("billing_payments") ||
        raw.includes("schema cache") ||
        raw.includes("does not exist");
      const hint = missingTable
        ? "Table billing manquante: executez supabase/migrations/006_billing_subscriptions.sql dans Supabase SQL Editor."
        : raw;
      return NextResponse.json(
        { success: false, error: `Enregistrement paiement impossible. ${hint}` },
        { status: 500 }
      );
    }

    const markPaymentFailed = async (payload?: Record<string, unknown>) => {
      const { error } = await billingDb
        .from("billing_payments")
        .update({
          status: "failed",
          ...(payload ? { payload } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("provider_tx_id", transactionId);
      if (error) {
        throw new Error(`Impossible de mettre à jour le statut du paiement: ${error.message}`);
      }
    };

    // Simulated payments must never create a pending or active entitlement.
    // Real activation is only permitted by a provider-verified callback.
    if (mode === "simulate" || !apiKey) {
      await markPaymentFailed();
      return NextResponse.json(
        {
          success: false,
          error:
            "Paiement Mobile Money non configure. Aucun abonnement ne peut etre active sans confirmation du fournisseur.",
        },
        { status: 503 }
      );
    }

    if (provider === "paydunya") {
      const keyError = validatePaydunyaKeys();
      if (keyError) {
        await markPaymentFailed();
        return NextResponse.json({ success: false, error: keyError }, { status: 400 });
      }
      if (!hasPaydunyaCredentials()) {
        await markPaymentFailed();
        return NextResponse.json(
          {
            success: false,
            error:
              "Cles PayDunya incompletes. Renseignez PAYMENT_API_KEY, PAYMENT_SECRET_KEY et PAYMENT_TOKEN.",
          },
          { status: 400 }
        );
      }

      const checkoutUrl = getPaydunyaCheckoutCreateUrl(mode);
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.wazo-digital.com").replace(
        /\/$/,
        ""
      );
      const callbackSecret = process.env.PAYMENT_CALLBACK_SECRET?.trim() ?? "";
      const isProd =
        process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
      if (isProd && !callbackSecret) {
        await markPaymentFailed();
        return NextResponse.json(
          {
            success: false,
            error:
              "PAYMENT_CALLBACK_SECRET manquant. Configurez-le sur Vercel avant d'accepter des paiements.",
          },
          { status: 503 }
        );
      }
      const callbackQuery = new URLSearchParams({ tx: transactionId });
      if (callbackSecret) {
        callbackQuery.set("secret", callbackSecret);
      }
      const callbackUrl = `${appUrl}/api/payments/momo/callback?${callbackQuery.toString()}`;
      const paydunyaController = new AbortController();
      const paydunyaTimeout = setTimeout(() => paydunyaController.abort(), 12_000);
      let res: Response;
      try {
        res = await fetch(checkoutUrl, {
          method: "POST",
          signal: paydunyaController.signal,
          headers: {
            "Content-Type": "application/json",
            "PAYDUNYA-MASTER-KEY": apiKey,
            "PAYDUNYA-PRIVATE-KEY": process.env.PAYMENT_SECRET_KEY || "",
            "PAYDUNYA-TOKEN": process.env.PAYMENT_TOKEN || "",
          },
          body: JSON.stringify({
            invoice: {
              total_amount: amount,
              description: `Wazo Digital - ${method}`,
            },
            store: { name: "Wazo Digital" },
            actions: {
              callback_url: callbackUrl,
              return_url: `${appUrl}/billing?tx=${transactionId}`,
              cancel_url: `${appUrl}/billing?tx=${transactionId}&status=cancelled`,
            },
          }),
        });
      } catch (paydunyaErr) {
        await markPaymentFailed();
        const paydunyaMsg =
          paydunyaErr instanceof Error && paydunyaErr.name === "AbortError"
            ? "PayDunya ne repond pas (delai depasse)."
            : "Impossible de joindre PayDunya.";
        return NextResponse.json({ success: false, error: paydunyaMsg }, { status: 502 });
      } finally {
        clearTimeout(paydunyaTimeout);
      }

      const rawBody = await res.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(rawBody) as Record<string, unknown>;
      } catch {
        const providerDown = rawBody.includes("Fatal error") || rawBody.includes("<html");
        await markPaymentFailed({ source: "app", error: "invalid_provider_response" });
        const hint = providerDown
          ? "L'API PayDunya ne repond pas correctement (panne cote fournisseur). Reessayez plus tard ou contactez le support PayDunya."
          : "Reponse PayDunya illisible (pas du JSON).";
        return NextResponse.json({ success: false, error: hint }, { status: 502 });
      }
      const providerPayload = payloadWithInvoiceToken({
        source: "app",
        phone: phone || null,
        ...data,
      });

      const checkoutLink =
        paydunyaCheckoutUrl(data.response_text) || paydunyaCheckoutUrl(data.url);

      const paydunyaOk = res.ok && data.response_code === "00" && Boolean(checkoutLink);

      if (!paydunyaOk) {
        await markPaymentFailed(providerPayload);
        const providerMessage = paydunyaProviderMessage(
          data.response_text,
          paydunyaProviderMessage(data.description, "PayDunya a refuse la creation de la facture.")
        );

        return NextResponse.json(
          {
            success: false,
            error: providerMessage,
            response_code: data.response_code,
            paydunya_help: paydunyaTroubleshootingHint(mode, providerMessage),
          },
          { status: 402 }
        );
      }

      const { error: saveProviderResponseError } = await billingDb
        .from("billing_payments")
        .update({ payload: providerPayload, updated_at: new Date().toISOString() })
        .eq("provider_tx_id", transactionId);
      if (saveProviderResponseError) {
        await markPaymentFailed(providerPayload);
        return NextResponse.json(
          { success: false, error: "Impossible d'enregistrer la réponse PayDunya." },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        transaction_id: transactionId,
        status: "pending",
        payment_provider: "paydunya",
        payment_environment: mode === "live" ? "paydunya_live" : "paydunya_test",
        checkout_url: checkoutLink,
        token: data.token,
        response_code: data.response_code,
      });
    }

    // CinetPay alternative
    if (provider === "cinetpay") {
      const callbackSecret = process.env.PAYMENT_CALLBACK_SECRET?.trim() ?? "";
      const isProd =
        process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
      if (isProd && !callbackSecret) {
        await markPaymentFailed();
        return NextResponse.json(
          {
            success: false,
            error: "PAYMENT_CALLBACK_SECRET manquant. Configurez-le avant d'accepter des paiements.",
          },
          { status: 503 }
        );
      }
      if (!process.env.CINETPAY_SITE_ID) {
        await markPaymentFailed();
        return NextResponse.json(
          { success: false, error: "CINETPAY_SITE_ID manquant." },
          { status: 400 }
        );
      }

      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.wazo-digital.com").replace(
        /\/$/,
        ""
      );
      const callbackQuery = new URLSearchParams({ tx: transactionId });
      if (callbackSecret) callbackQuery.set("secret", callbackSecret);
      const cinetController = new AbortController();
      const cinetTimeout = setTimeout(() => cinetController.abort(), 12_000);
      let cinetResponse: Response;
      try {
        cinetResponse = await fetch("https://api-checkout.cinetpay.com/v2/payment", {
          method: "POST",
          signal: cinetController.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            apikey: apiKey,
            site_id: process.env.CINETPAY_SITE_ID,
            transaction_id: transactionId,
            amount,
            currency: "XOF",
            description: `Wazo - ${method}`,
            notify_url: `${appUrl}/api/payments/momo/callback?${callbackQuery.toString()}`,
            return_url: `${appUrl}/billing?tx=${transactionId}`,
            channels: "ALL",
          }),
        });
      } catch (cinetError) {
        await markPaymentFailed();
        const message =
          cinetError instanceof Error && cinetError.name === "AbortError"
            ? "CinetPay ne répond pas (délai dépassé)."
            : "Impossible de joindre CinetPay.";
        return NextResponse.json({ success: false, error: message }, { status: 502 });
      } finally {
        clearTimeout(cinetTimeout);
      }

      let data: Record<string, unknown>;
      try {
        const parsed = await cinetResponse.json();
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Réponse CinetPay invalide.");
        }
        data = parsed as Record<string, unknown>;
      } catch {
        await markPaymentFailed();
        return NextResponse.json(
          { success: false, error: "Réponse CinetPay illisible." },
          { status: 502 }
        );
      }
      const result = parseCinetPayCheckoutResponse(cinetResponse.ok, data);
      const { error: saveCinetPayResponseError } = await billingDb
        .from("billing_payments")
        .update({
          payload: { source: "app", phone: phone || null, ...data },
          ...(result.ok ? {} : { status: "failed" }),
          updated_at: new Date().toISOString(),
        })
        .eq("provider_tx_id", transactionId);
      if (saveCinetPayResponseError) {
        await markPaymentFailed({ source: "app", error: "failed_to_store_provider_response" });
        return NextResponse.json(
          { success: false, error: "Impossible d'enregistrer la réponse CinetPay." },
          { status: 500 }
        );
      }
      if (!result.ok) {
        return NextResponse.json(
          { success: false, transaction_id: transactionId, error: result.error },
          { status: 402 }
        );
      }
      return NextResponse.json({
        success: true,
        transaction_id: transactionId,
        status: "pending",
        checkout_url: result.checkoutUrl,
        payment_provider: "cinetpay",
      });
    }

    await markPaymentFailed();
    return NextResponse.json({ success: false, error: "Fournisseur de paiement inconnu." }, { status: 400 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur lors du paiement.";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
