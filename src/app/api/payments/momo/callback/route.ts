import { NextRequest, NextResponse } from "next/server";
import { addDays } from "@/lib/billing";
import { confirmPaydunyaInvoice, extractPaydunyaInvoiceToken, getPaymentMode } from "@/lib/paydunya";
import { secretsEqual } from "@/lib/secret-compare";
import { createServiceSupabase } from "@/lib/supabase/server";
import { notifyStoreSubscribers } from "@/lib/push-server";
import { fulfillPendingSalePayment, type SaleCheckoutPayload } from "@/lib/sale-payment";

function isProductionLike(): boolean {
  return (
    process.env.VERCEL_ENV === "production" ||
    process.env.NODE_ENV === "production"
  );
}

function assertCallbackSecret(request: NextRequest): NextResponse | null {
  const callbackSecret = process.env.PAYMENT_CALLBACK_SECRET?.trim();
  if (!callbackSecret) {
    if (isProductionLike()) {
      console.error("[payments/callback] PAYMENT_CALLBACK_SECRET manquant en production");
      return NextResponse.json(
        { success: false, error: "Callback paiement non configure." },
        { status: 503 }
      );
    }
    return null;
  }

  const headerSecret = request.headers.get("x-callback-secret");
  const querySecret = request.nextUrl.searchParams.get("secret");
  const validHeader = secretsEqual(headerSecret, callbackSecret);
  const validQuery = secretsEqual(querySecret, callbackSecret);
  if (!validHeader && !validQuery) {
    return NextResponse.json(
      { success: false, error: "Signature callback invalide." },
      { status: 401 }
    );
  }
  return null;
}

function extractInvoiceToken(payload: Record<string, unknown>): string | null {
  return extractPaydunyaInvoiceToken(payload);
}

function extractTransactionId(payload: Record<string, unknown>, fallback: string | null): string | null {
  const direct = payload.transaction_id ?? payload.txid ?? payload.tx ?? payload.cpm_trans_id;
  if (typeof direct === "string" && direct.trim()) return direct.trim();

  const custom = payload.custom_data;
  if (custom && typeof custom === "object") {
    const wazoTx = (custom as Record<string, unknown>).wazo_tx;
    if (typeof wazoTx === "string" && wazoTx.trim()) return wazoTx.trim();
  }

  const data = payload.data;
  if (data && typeof data === "object") {
    const nested = data as Record<string, unknown>;
    const nestedTx = nested.transaction_id ?? nested.wazo_tx;
    if (typeof nestedTx === "string" && nestedTx.trim()) return nestedTx.trim();
    const nestedCustom = nested.custom_data;
    if (nestedCustom && typeof nestedCustom === "object") {
      const wazoTx = (nestedCustom as Record<string, unknown>).wazo_tx;
      if (typeof wazoTx === "string" && wazoTx.trim()) return wazoTx.trim();
    }
  }
  return fallback;
}

function isSuccessfulPayment(payload: Record<string, unknown>): boolean {
  // Empty body + known tx in query: PayDunya sometimes notifies with minimal body.
  // Prefer explicit success markers when present.
  const status = String(payload.status ?? payload.payment_status ?? payload.cpm_result ?? "").toLowerCase();
  if (["success", "succeeded", "paid", "completed", "accepted", "ok"].includes(status)) {
    return true;
  }
  const code = String(payload.code ?? payload.cpm_code ?? payload.response_code ?? "");
  if (code === "00" || code === "201") return true;

  // PayDunya invoice status field
  const invoiceStatus = String(
    (payload as { invoice?: { status?: string } }).invoice?.status ?? ""
  ).toLowerCase();
  if (["completed", "paid"].includes(invoiceStatus)) return true;

  // If payload is empty but we have a query tx, treat as success only when kind=sale
  // is handled by caller with emptyPayloadOk flag — default false for billing safety.
  return false;
}

async function paymentConfirmed(
  payload: Record<string, unknown>,
  storedPayload?: Record<string, unknown> | null,
  provider?: string
): Promise<boolean> {
  const invoiceToken =
    extractInvoiceToken(payload) ||
    extractInvoiceToken((storedPayload || {}) as Record<string, unknown>);
  if (invoiceToken) {
    const confirm = await confirmPaydunyaInvoice(invoiceToken, getPaymentMode());
    return confirm.ok;
  }
  if (provider === "cinetpay") {
    const apikey = process.env.PAYMENT_API_KEY?.trim();
    const siteId = process.env.CINETPAY_SITE_ID?.trim();
    const transactionId =
      extractTransactionId(payload, null) ||
      extractTransactionId((storedPayload || {}) as Record<string, unknown>, null);
    if (!apikey || !siteId || !transactionId) return false;

    try {
      const response = await fetch("https://api-checkout.cinetpay.com/v2/payment/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apikey,
          site_id: siteId,
          transaction_id: transactionId,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const code = String(result.code ?? "");
      const data =
        result.data && typeof result.data === "object"
          ? (result.data as Record<string, unknown>)
          : {};
      const status = String(
        result.status ?? data.status ?? result.message ?? ""
      ).toLowerCase();
      return (
        response.ok &&
        (code === "00" || code === "201") &&
        ["accepted", "success", "succeeded", "completed", "paid", "ok"].includes(status)
      );
    } catch {
      return false;
    }
  }
  // Sans facture confirmée par PayDunya, un status=success envoyé par l'appelant ne compte pas.
  if (isProductionLike() && getPaymentMode() !== "simulate") {
    return false;
  }
  return isSuccessfulPayment(payload);
}

async function handleSaleCallback(
  serviceSupabase: Awaited<ReturnType<typeof createServiceSupabase>>,
  txId: string,
  payload: Record<string, unknown>
) {
  const { data: payment, error } = await serviceSupabase
    .from("sale_payments")
    .select("id,store_id,status,sale_payload,sale_id,provider_tx_id,payload,amount,provider")
    .eq("provider_tx_id", txId)
    .maybeSingle();

  if (error || !payment) return null;

  const stored =
    payment.payload && typeof payment.payload === "object"
      ? (payment.payload as Record<string, unknown>)
      : {};
  const confirmed = await paymentConfirmed(payload, stored, payment.provider);
  const now = new Date().toISOString();

  if (!confirmed) {
    const status = String(
      payload.status ?? payload.payment_status ?? payload.cpm_result ?? ""
    ).toLowerCase();
    const explicitFail = ["failed", "cancelled", "canceled", "error", "rejected"].includes(
      status
    );
    if (!explicitFail) {
      return NextResponse.json({
        success: true,
        kind: "sale",
        transaction_id: txId,
        status: "pending",
      });
    }
    await serviceSupabase
      .from("sale_payments")
      .update({ status: "failed", payload, updated_at: now })
      .eq("id", payment.id);
    return NextResponse.json({
      success: true,
      kind: "sale",
      transaction_id: txId,
      status: "failed",
    });
  }

  if (payment.status === "succeeded" && payment.sale_id) {
    return NextResponse.json({
      success: true,
      kind: "sale",
      transaction_id: txId,
      status: "succeeded",
      sale_id: payment.sale_id,
    });
  }

  const previousPayload =
    payment.payload && typeof payment.payload === "object"
      ? (payment.payload as Record<string, unknown>)
      : {};
  await serviceSupabase
    .from("sale_payments")
    .update({ payload: { ...previousPayload, callback: payload }, updated_at: now })
    .eq("id", payment.id);

  const fulfilled = await fulfillPendingSalePayment(serviceSupabase, {
    storeId: payment.store_id,
    salePayload: payment.sale_payload as SaleCheckoutPayload,
    providerTxId: payment.provider_tx_id,
  });

  if ("error" in fulfilled) {
    await serviceSupabase
      .from("sale_payments")
      .update({ status: "failed", updated_at: new Date().toISOString() })
      .eq("id", payment.id);
    return NextResponse.json(
      { success: false, kind: "sale", error: fulfilled.error },
      { status: 500 }
    );
  }

  const source = (payment.payload as { source?: string } | null)?.source;
  if (source === "boutique") {
    const items = (payment.sale_payload as SaleCheckoutPayload)?.items || [];
    const productName = items[0]?.name || "Produit";
    await notifyStoreSubscribers(serviceSupabase, payment.store_id, {
      title: "Paiement MoMo reçu",
      body: `${productName} — ${Number(payment.amount) || 0} FCFA`,
      url: "/dashboard",
    });
  }

  return NextResponse.json({
    success: true,
    kind: "sale",
    transaction_id: txId,
    status: "succeeded",
    sale_id: fulfilled.saleId,
  });
}

async function handleCallback(request: NextRequest, payload: Record<string, unknown>) {
  try {
    const authError = assertCallbackSecret(request);
    if (authError) return authError;

    const fallbackTx = request.nextUrl.searchParams.get("tx");
    const kind = request.nextUrl.searchParams.get("kind");
    const txId = extractTransactionId(payload, fallbackTx);
    if (!txId) {
      return NextResponse.json({ success: false, error: "Transaction introuvable." }, { status: 400 });
    }

    const serviceSupabase = await createServiceSupabase();
    const preferSale = kind === "sale" || txId.startsWith("SALE-");

    if (preferSale) {
      const saleResult = await handleSaleCallback(serviceSupabase, txId, payload);
      if (saleResult) return saleResult;
    } else {
      const saleResult = await handleSaleCallback(serviceSupabase, txId, payload);
      if (saleResult) return saleResult;
    }

    const { data: payment, error: paymentError } = await serviceSupabase
      .from("billing_payments")
      .select("id,store_id,plan,provider,payload")
      .eq("provider_tx_id", txId)
      .maybeSingle();

    if (paymentError || !payment) {
      return NextResponse.json({ success: false, error: "Paiement inconnu." }, { status: 404 });
    }

    const stored =
      payment.payload && typeof payment.payload === "object"
        ? (payment.payload as Record<string, unknown>)
        : {};
    const success = await paymentConfirmed(payload, stored, payment.provider);
    if (!success) {
      const status = String(
        payload.status ?? payload.payment_status ?? payload.cpm_result ?? ""
      ).toLowerCase();
      const explicitFail = ["failed", "cancelled", "canceled", "error", "rejected"].includes(
        status
      );
      if (!explicitFail) {
        return NextResponse.json({
          success: true,
          kind: "billing",
          transaction_id: txId,
          status: "pending",
        });
      }
    }
    const now = new Date().toISOString();
    await serviceSupabase
      .from("billing_payments")
      .update({
        status: success ? "succeeded" : "failed",
        payload,
        updated_at: now,
      })
      .eq("id", payment.id);

    if (success) {
      const periodEnd = addDays(new Date().toISOString().slice(0, 10), 30);
      await serviceSupabase.from("billing_subscriptions").upsert(
        {
          store_id: payment.store_id,
          plan: payment.plan,
          status: "active",
          current_period_end: periodEnd,
          last_payment_at: now,
          provider: payment.provider,
          updated_at: now,
        },
        { onConflict: "store_id" }
      );
    }

    return NextResponse.json({
      success: true,
      kind: "billing",
      transaction_id: txId,
      status: success ? "succeeded" : "failed",
    });
  } catch {
    return NextResponse.json({ success: false, error: "Erreur callback paiement." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return handleCallback(request, payload);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tx = params.get("tx");
  if (!tx) {
    return NextResponse.json({ success: false, error: "Transaction introuvable." }, { status: 404 });
  }

  const payload: Record<string, unknown> = {};
  for (const [key, value] of params.entries()) {
    payload[key] = value;
  }
  return handleCallback(request, payload);
}
