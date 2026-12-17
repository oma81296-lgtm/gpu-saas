import crypto from "node:crypto";
import {
  BRAND,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  formatUsd,
  usdToMicroUsd,
} from "./brand";
import { isTrustedCheckoutUrl } from "./payment-provider";

export type KelviqEnvironment = "sandbox" | "production";

export interface KelviqAuthoritativeTopUp {
  amountUsd: number;
  amountMicroUsd: number;
  label: string;
}

export interface KelviqCheckoutSessionDetails {
  id: string;
  status?: string;
  amount?: string;
  currency?: string;
  customer?: {
    customerId?: string | null;
    email?: string | null;
    name?: string | null;
  } | null;
  data?: {
    customAmount?: number | null;
    taxBehavior?: string | null;
  } | null;
  metadata?: Record<string, string> | null;
  order?: {
    id?: string | null;
    status?: string | null;
    billingType?: string | null;
    amountSubtotal?: string | null;
    amountTax?: string | null;
    amountTotal?: string | null;
    saleCurrency?: string | null;
  } | null;
}

export function getKelviqEnvironment(): KelviqEnvironment {
  const raw = (process.env.KELVIQ_ENV || "sandbox").trim().toLowerCase();
  if (raw === "production" || raw === "live") return "production";
  return "sandbox";
}

export function isKelviqSandboxMode(): boolean {
  return getKelviqEnvironment() === "sandbox";
}

function getKelviqApiKey(): string {
  const apiKey = (process.env.KELVIQ_SERVER_API_KEY || "").trim();
  if (!apiKey || apiKey === "kq_server_your_api_key_here") {
    throw new Error("KELVIQ_SERVER_API_KEY is not configured on the server.");
  }
  return apiKey;
}

function getKelviqBaseUrl(): string {
  const override = (process.env.KELVIQ_API_BASE_URL || "").trim().replace(/\/$/, "");
  if (override) return override;
  return isKelviqSandboxMode()
    ? "https://sandboxapi.kelviq.com/api/v1"
    : "https://api.kelviq.com/api/v1";
}

export function getKelviqCreditsPlanIdentifier(): string {
  const planId = (process.env.KELVIQ_PLAN_CREDITS || "prepaid-credits").trim();
  if (!planId) {
    throw new Error("KELVIQ_PLAN_CREDITS is not configured on the server.");
  }
  return planId;
}

/**
 * Canonical ledger reference ID for a completed Kelviq checkout session.
 */
export function buildKelviqCheckoutReferenceId(checkoutSessionId: string): string {
  return `kelviq_checkout_${checkoutSessionId.trim()}`;
}

/**
 * Canonical ledger reference ID for a Kelviq refund.
 */
export function buildKelviqRefundReferenceId(refundId: string): string {
  return `kelviq_refund_${refundId.trim()}`;
}

/**
 * Resolves the pre-tax credit top-up amount from a Kelviq `checkout.completed` payload.
 * Under `taxBehavior: "EXCLUSIVE"`, `amount_units` may include tax collected by Kelviq,
 * so we prefer the server-stamped `metadata.amount_usd` once verified against `amount_units`.
 */
export function resolveKelviqTopUp(params: {
  metadataAmountUsd?: string;
  amountUnitsCents?: number;
}): KelviqAuthoritativeTopUp | null {
  const hasAmountUnits =
    typeof params.amountUnitsCents === "number" &&
    Number.isFinite(params.amountUnitsCents) &&
    params.amountUnitsCents > 0;

  if (params.metadataAmountUsd && /^\d+$/.test(params.metadataAmountUsd.trim())) {
    const metaUsd = Number.parseInt(params.metadataAmountUsd.trim(), 10);
    if (metaUsd >= TOPUP_MIN_USD && metaUsd <= TOPUP_MAX_USD) {
      // If amount_units is present, ensure the paid amount is at least the pre-tax credit amount
      if (!hasAmountUnits || Math.round(params.amountUnitsCents as number) >= metaUsd * 100) {
        return {
          amountUsd: metaUsd,
          amountMicroUsd: usdToMicroUsd(metaUsd),
          label: `${formatUsd(metaUsd, 0)} credits`,
        };
      }
    }
  }

  if (hasAmountUnits) {
    const cents = Math.round(params.amountUnitsCents as number);
    const amountUsd = cents / 100;
    return {
      amountUsd,
      amountMicroUsd: usdToMicroUsd(amountUsd),
      label: `${formatUsd(amountUsd, cents % 100 === 0 ? 0 : 2)} credits`,
    };
  }

  return null;
}

/**
 * Creates a hosted Kelviq one-time checkout session for a prepaid credit top-up.
 */
export async function createKelviqCheckout(params: {
  amountUsd: number;
  userId: string;
  email: string;
  countryCode?: string | null;
  ipAddress?: string | null;
}): Promise<{
  checkoutUrl: string;
  checkoutId: string;
  amountUsd: number;
  provider: "kelviq";
}> {
  const apiKey = getKelviqApiKey();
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

  const planIdentifier = getKelviqCreditsPlanIdentifier();
  const requestId = crypto.randomUUID();
  const appUrl = BRAND.appUrl.replace(/\/$/, "");

  const payload: Record<string, unknown> = {
    planIdentifier,
    chargePeriod: "ONE_TIME",
    customerId: params.userId,
    email: params.email,
    lockEmail: true,
    currencyCode: "USD",
    customAmount: amountUsd,
    taxBehavior: "EXCLUSIVE",
    discountsEnabled: false,
    successUrl: `${appUrl}/billing?status=success&provider=kelviq&amount=${amountUsd}`,
    cancelUrl: `${appUrl}/billing?status=cancelled&provider=kelviq`,
    metadata: {
      user_id: params.userId,
      amount_usd: String(amountUsd),
      request_id: requestId,
    },
  };

  if (params.countryCode && /^[A-Z]{2}$/.test(params.countryCode)) {
    payload.defaultBillingCountry = params.countryCode;
  }
  if (params.ipAddress && params.ipAddress.trim()) {
    payload.ipAddress = params.ipAddress.trim();
  }

  const baseUrl = getKelviqBaseUrl();
  const res = await fetch(`${baseUrl}/checkout/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as {
    checkoutUrl?: string;
    checkoutSessionId?: string;
    error?: string;
    detail?: string;
    message?: string | string[];
  };

  if (!res.ok || !data.checkoutUrl) {
    const rawMsg =
      data.error ||
      data.detail ||
      (Array.isArray(data.message) ? data.message.join(", ") : data.message);
    throw new Error(rawMsg || `Kelviq checkout failed (${res.status})`);
  }

  if (!isTrustedCheckoutUrl(data.checkoutUrl, "kelviq")) {
    throw new Error("Untrusted checkout URL returned by Kelviq.");
  }

  return {
    checkoutUrl: data.checkoutUrl,
    checkoutId: data.checkoutSessionId || "",
    amountUsd,
    provider: "kelviq",
  };
}

/**
 * Fetches an authoritative checkout session directly from Kelviq's API:
 * `GET /api/v1/checkout/sessions/{session_id}/`.
 * Used for server-side verification on hosted-checkout return (works even in
 * local development without a public webhook tunnel, and as a fast backup to
 * `checkout.completed` webhooks in production).
 */
export async function getKelviqCheckoutSession(
  checkoutSessionId: string
): Promise<KelviqCheckoutSessionDetails | null> {
  const cleanId = checkoutSessionId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) {
    return null;
  }

  const apiKey = getKelviqApiKey();
  const baseUrl = getKelviqBaseUrl();
  const res = await fetch(
    `${baseUrl}/checkout/sessions/${encodeURIComponent(cleanId)}/`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
    }
  );

  if (!res.ok) {
    return null;
  }

  return (await res.json()) as KelviqCheckoutSessionDetails;
}

/**
 * Creates a fresh, signed Kelviq Customer Portal session URL for the given
 * customer (`POST /api/v1/portal/session/`). Tokens expire, so always generate
 * a new session per click.
 */
export async function createKelviqPortalSession(customerId: string): Promise<{
  portalUrl: string;
}> {
  const cleanCustomerId = customerId.trim();
  if (!cleanCustomerId) {
    throw new Error("Missing customer ID for billing portal session.");
  }

  const apiKey = getKelviqApiKey();
  const baseUrl = getKelviqBaseUrl();
  const res = await fetch(`${baseUrl}/portal/session/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ customerId: cleanCustomerId }),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    customerPortalUrl?: string;
    signedPortalUrl?: string;
    error?: string;
    detail?: string;
    message?: string | string[];
  };

  if (res.status === 404) {
    throw new Error(
      "No invoices available yet. Complete your first credit top-up to access invoices and receipts."
    );
  }

  if (!res.ok) {
    const rawMsg =
      data.error ||
      data.detail ||
      (Array.isArray(data.message) ? data.message.join(", ") : data.message);
    throw new Error(rawMsg || `Failed to open billing portal (${res.status})`);
  }

  let portalUrl = data.signedPortalUrl?.trim() || "";
  if (!portalUrl && data.customerPortalUrl && data.token) {
    const parsed = new URL(data.customerPortalUrl);
    parsed.searchParams.set("token", data.token);
    portalUrl = parsed.toString();
  }

  if (!portalUrl || !isTrustedCheckoutUrl(portalUrl, "kelviq")) {
    throw new Error("Untrusted billing portal URL returned by Kelviq.");
  }

  return { portalUrl };
}

/**
 * Verifies Kelviq webhook HMAC-SHA256 signature per official spec:
 * - Signed payload: `${webhook-id}.${webhook-timestamp}.${rawBody}`
 * - Header `webhook-signature`: `v1,<hex_digest>`
 * - Rejects timestamps older/newer than 5 minutes (300s) for replay protection.
 */
export function verifyKelviqWebhookSignature(params: {
  rawBody: string;
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
}): boolean {
  const secret = (process.env.KELVIQ_WEBHOOK_SECRET || "").trim();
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

  const commaIdx = webhookSignature.indexOf(",");
  if (commaIdx === -1) return false;
  const version = webhookSignature.slice(0, commaIdx).trim();
  const providedHex = webhookSignature.slice(commaIdx + 1).trim();
  if (version !== "v1" || !/^[0-9a-fA-F]+$/.test(providedHex)) {
    return false;
  }

  const signedPayload = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(signedPayload, "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const providedBuf = Buffer.from(providedHex, "hex");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
