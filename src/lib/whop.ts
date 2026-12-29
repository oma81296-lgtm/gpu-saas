import crypto from "node:crypto";
import {
  BRAND,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  formatUsd,
  usdToMicroUsd,
} from "./brand";
import { isTrustedCheckoutUrl } from "./payment-provider";

export type WhopEnvironment = "sandbox" | "production";

export const WHOP_API_VERSION_DATE = "2026-08-21-1";

export interface WhopAuthoritativeTopUp {
  amountUsd: number;
  amountMicroUsd: number;
  label: string;
}

export interface WhopMoneyAmount {
  amount?: string | number | null;
  currency?: string | null;
}

export interface WhopPaymentDetails {
  id: string;
  status?: string | null;
  substatus?: string | null;
  checkout_configuration_id?: string | null;
  risk_score?: number | null;
  failure_message?: string | null;
  metadata?: Record<string, string> | null;
  subtotal?: WhopMoneyAmount | number | string | null;
  total?: WhopMoneyAmount | number | string | null;
  usd_total?: WhopMoneyAmount | number | string | null;
  amount_charged?: WhopMoneyAmount | number | string | null;
  refunded_amount?: WhopMoneyAmount | number | string | null;
  member?: {
    id?: string | null;
    email?: string | null;
  } | null;
  user?: {
    id?: string | null;
    email?: string | null;
  } | null;
  email?: string | null;
}

export type WhopThreeDsLevel =
  | "mandate_challenge"
  | "mandate_if_required"
  | "frictionless_if_required";

export function getWhopThreeDsLevel(): WhopThreeDsLevel {
  const raw = (process.env.WHOP_THREE_DS_LEVEL || "mandate_if_required")
    .trim()
    .toLowerCase();
  if (
    raw === "mandate_challenge" ||
    raw === "mandate_if_required" ||
    raw === "frictionless_if_required"
  ) {
    return raw;
  }
  return "mandate_if_required";
}

export function getWhopEnvironment(): WhopEnvironment {
  const raw = (process.env.WHOP_ENV || "production").trim().toLowerCase();
  if (raw === "sandbox" || raw === "test") return "sandbox";
  return "production";
}

export function isWhopSandboxMode(): boolean {
  return getWhopEnvironment() === "sandbox";
}

function getWhopApiKey(): string {
  const apiKey = (process.env.WHOP_API_KEY || "").trim();
  if (!apiKey || apiKey === "whop_your_api_key_here") {
    throw new Error("WHOP_API_KEY is not configured on the server.");
  }
  return apiKey;
}

export function getWhopAccountId(): string {
  const accountId = (process.env.WHOP_ACCOUNT_ID || "").trim();
  if (!accountId || !accountId.startsWith("biz_")) {
    throw new Error(
      "WHOP_ACCOUNT_ID (biz_...) is not configured on the server."
    );
  }
  return accountId;
}

function getWhopBaseUrl(): string {
  const override = (process.env.WHOP_API_BASE_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (override) return override;
  return isWhopSandboxMode()
    ? "https://sandbox-api.whop.com/api/v1"
    : "https://api.whop.com/api/v1";
}

export function getWhopOrdersPortalUrl(): string {
  return isWhopSandboxMode()
    ? "https://sandbox.whop.com/orders"
    : "https://whop.com/orders";
}

/**
 * Canonical ledger reference ID for a completed Whop payment (`pay_...`).
 * Shared between `/api/billing/verify` and `/api/webhooks/whop` so they can
 * never diverge into a double-credit.
 */
export function buildWhopPaymentReferenceId(paymentId: string): string {
  return `whop_payment_${paymentId.trim()}`;
}

export function buildWhopRefundReferenceId(refundId: string): string {
  return `whop_refund_${refundId.trim()}`;
}

export function buildWhopDisputeReferenceId(disputeId: string): string {
  return `whop_dispute_${disputeId.trim()}`;
}

export function extractWhopMoneyUsd(
  val: WhopMoneyAmount | number | string | null | undefined
): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") {
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  if (typeof val === "string") {
    const parsed = Number.parseFloat(val.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  if (typeof val === "object" && val.amount !== null && val.amount !== undefined) {
    const parsed =
      typeof val.amount === "number"
        ? val.amount
        : Number.parseFloat(String(val.amount).trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

/**
 * Resolves the authoritative pre-tax credit top-up amount from a Whop payment.
 * Prefers server-stamped `metadata.amount_usd` once cross-checked against the
 * paid subtotal/total so tax or buyer fees are never accidentally credited.
 */
export function resolveWhopTopUp(params: {
  metadataAmountUsd?: string | null;
  subtotalUsd?: number | null;
  totalUsd?: number | null;
}): WhopAuthoritativeTopUp | null {
  const observedUsd = params.subtotalUsd ?? params.totalUsd ?? null;

  if (
    params.metadataAmountUsd &&
    /^\d+$/.test(params.metadataAmountUsd.trim())
  ) {
    const metaUsd = Number.parseInt(params.metadataAmountUsd.trim(), 10);
    if (metaUsd >= TOPUP_MIN_USD && metaUsd <= TOPUP_MAX_USD) {
      if (observedUsd === null || observedUsd + 0.01 >= metaUsd) {
        return {
          amountUsd: metaUsd,
          amountMicroUsd: usdToMicroUsd(metaUsd),
          label: `${formatUsd(metaUsd, 0)} credits`,
        };
      }
    }
  }

  if (observedUsd !== null && observedUsd > 0) {
    const roundedCents = Math.round(observedUsd * 100);
    const amountUsd = roundedCents / 100;
    return {
      amountUsd,
      amountMicroUsd: usdToMicroUsd(amountUsd),
      label: `${formatUsd(amountUsd, roundedCents % 100 === 0 ? 0 : 2)} credits`,
    };
  }

  return null;
}

/**
 * Creates a hosted Whop one-time checkout configuration (`POST /checkout_configurations`)
 * with an inline one-time variant priced at `amountUsd`.
 */
export async function createWhopCheckout(params: {
  amountUsd: number;
  userId: string;
  email: string;
}): Promise<{
  checkoutUrl: string;
  checkoutId: string;
  amountUsd: number;
  provider: "whop";
}> {
  const apiKey = getWhopApiKey();
  const accountId = getWhopAccountId();
  const amountUsd = Math.trunc(params.amountUsd);

  if (
    !Number.isInteger(params.amountUsd) ||
    amountUsd < TOPUP_MIN_USD ||
    amountUsd > TOPUP_MAX_USD
  ) {
    throw new Error(
      `Top-up amount must be a whole dollar amount between $${TOPUP_MIN_USD} and $${TOPUP_MAX_USD}.`
    );
  }

  const productId = (process.env.WHOP_PRODUCT_ID || "").trim();
  const requestId = crypto.randomUUID();
  const appUrl = BRAND.appUrl.replace(/\/$/, "");

  const threeDsLevel = getWhopThreeDsLevel();
  const variant: Record<string, unknown> = {
    account_id: accountId,
    visibility: "hidden",
    billing_type: "one_time",
    release_method: "buy_now",
    currency: "usd",
    initial_price: amountUsd,
    // Single-use inline plan: prevents a completed checkout URL from being
    // reused for additional purchases while keeping normal one-time payments
    // completely frictionless.
    force_create_new_plan: true,
    unlimited_stock: false,
    stock: 1,
    three_ds_level: threeDsLevel,
  };
  if (productId && productId.startsWith("prod_")) {
    variant.product_id = productId;
  }

  const redirectBase = (process.env.WHOP_REDIRECT_BASE_URL || appUrl)
    .trim()
    .replace(/\/$/, "");
  const redirectUrl = redirectBase.startsWith("https://")
    ? `${redirectBase}/billing?status=success&provider=whop&amount=${amountUsd}`
    : undefined;

  const payload: Record<string, unknown> = {
    account_id: accountId,
    mode: "payment",
    ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
    variant,
    metadata: {
      user_id: params.userId,
      email: params.email,
      amount_usd: String(amountUsd),
      request_id: requestId,
    },
  };

  const baseUrl = getWhopBaseUrl();
  const res = await fetch(`${baseUrl}/checkout_configurations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "Api-Version-Date": WHOP_API_VERSION_DATE,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    purchase_url?: string;
    error?: { message?: string } | string;
    message?: string;
  };

  if (!res.ok || !data.purchase_url) {
    const errMsg =
      typeof data.error === "string"
        ? data.error
        : data.error?.message || data.message;
    throw new Error(errMsg || `Whop checkout failed (${res.status})`);
  }

  if (!isTrustedCheckoutUrl(data.purchase_url, "whop")) {
    throw new Error("Untrusted checkout URL returned by Whop.");
  }

  return {
    checkoutUrl: data.purchase_url,
    checkoutId: data.id || "",
    amountUsd,
    provider: "whop",
  };
}

/**
 * Deletes a Whop checkout configuration (`DELETE /checkout_configurations/{id}`)
 * so its `purchase_url` can no longer be used for further payment attempts.
 * Safe to call best-effort after payment completion or fraud detection.
 */
export async function deleteWhopCheckoutConfiguration(
  checkoutConfigId: string
): Promise<boolean> {
  const cleanId = checkoutConfigId.trim();
  if (!cleanId || !/^ch_[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) {
    return false;
  }

  try {
    const apiKey = getWhopApiKey();
    const baseUrl = getWhopBaseUrl();
    const res = await fetch(
      `${baseUrl}/checkout_configurations/${encodeURIComponent(cleanId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Api-Version-Date": WHOP_API_VERSION_DATE,
        },
        cache: "no-store",
      }
    );
    return res.ok;
  } catch (err) {
    console.error("[whop:delete-checkout-config]", cleanId, err);
    return false;
  }
}

/**
 * Fetches an authoritative Whop payment directly by payment ID (`pay_...`):
 * `GET /payments/{id}`.
 */
export async function getWhopPayment(
  paymentId: string
): Promise<WhopPaymentDetails | null> {
  const cleanId = paymentId.trim();
  if (!cleanId || !/^pay_[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) {
    return null;
  }

  const apiKey = getWhopApiKey();
  const baseUrl = getWhopBaseUrl();

  const res = await fetch(
    `${baseUrl}/payments/${encodeURIComponent(cleanId)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Api-Version-Date": WHOP_API_VERSION_DATE,
      },
      cache: "no-store",
    }
  );

  if (!res.ok) return null;
  return (await res.json()) as WhopPaymentDetails;
}

/**
 * Looks up a completed Whop payment for a given checkout configuration ID (`ch_...`)
 * by querying `GET /payments?account_id=...&first=25`.
 */
export async function findWhopPaymentByCheckoutConfigId(
  checkoutConfigId: string
): Promise<WhopPaymentDetails | null> {
  const cleanId = checkoutConfigId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) {
    return null;
  }

  const apiKey = getWhopApiKey();
  const accountId = getWhopAccountId();
  const baseUrl = getWhopBaseUrl();

  const url = `${baseUrl}/payments?account_id=${encodeURIComponent(accountId)}&first=25`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Api-Version-Date": WHOP_API_VERSION_DATE,
    },
    cache: "no-store",
  });

  if (!res.ok) return null;

  const json = (await res.json().catch(() => ({}))) as {
    data?: WhopPaymentDetails[];
  };
  const payments = Array.isArray(json.data) ? json.data : [];
  return (
    payments.find((p) => p.checkout_configuration_id === cleanId) || null
  );
}

/**
 * Verifies Whop Standard Webhooks HMAC-SHA256 signature per official spec:
 * - Signed payload: `${webhook-id}.${webhook-timestamp}.${rawBody}`
 * - Key: UTF-8 bytes of the full `ws_...` secret (do NOT strip prefix or base64-decode)
 * - Header `webhook-signature`: space-delimited entries like `v1,<base64_digest>`
 * - Rejects timestamps older/newer than 5 minutes (300s) for replay protection.
 */
export function verifyWhopWebhookSignature(params: {
  rawBody: string;
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
}): boolean {
  const secret = (process.env.WHOP_WEBHOOK_SECRET || "").trim();
  const { rawBody, webhookId, webhookTimestamp, webhookSignature } = params;
  if (!secret || !webhookId || !webhookTimestamp || !webhookSignature) {
    return false;
  }

  const ts = Number.parseInt(webhookTimestamp.trim(), 10);
  if (!Number.isFinite(ts)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > 300) {
    return false;
  }

  const signedPayload = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expectedB64 = crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(signedPayload, "utf8")
    .digest("base64");
  const expectedBuf = Buffer.from(expectedB64, "utf8");

  // Standard Webhooks allows multiple space-delimited signatures (e.g. during secret rotation)
  const candidates = webhookSignature.trim().split(/\s+/);
  for (const entry of candidates) {
    const commaIdx = entry.indexOf(",");
    if (commaIdx === -1) continue;
    const version = entry.slice(0, commaIdx).trim();
    const providedB64 = entry.slice(commaIdx + 1).trim();
    if (version !== "v1" || !providedB64) continue;
    const providedBuf = Buffer.from(providedB64, "utf8");
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return true;
    }
  }

  return false;
}
