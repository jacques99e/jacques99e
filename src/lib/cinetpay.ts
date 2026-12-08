export async function confirmCinetPayPayment(
  transactionId: string | null | undefined
): Promise<boolean> {
  const apiKey = process.env.PAYMENT_API_KEY?.trim();
  const siteId = process.env.CINETPAY_SITE_ID?.trim();
  if (!apiKey || !siteId || typeof transactionId !== "string" || !transactionId.trim()) {
    return false;
  }

  try {
    const response = await fetch("https://api-checkout.cinetpay.com/v2/payment/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apikey: apiKey,
        site_id: siteId,
        transaction_id: transactionId,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const data =
      result.data && typeof result.data === "object"
        ? (result.data as Record<string, unknown>)
        : {};
    const code = String(result.code ?? "");
    const status = String(result.status ?? data.status ?? result.message ?? "").toLowerCase();
    return (
      response.ok &&
      (code === "00" || code === "201") &&
      ["accepted", "success", "succeeded", "completed", "paid", "ok"].includes(status)
    );
  } catch {
    return false;
  }
}
