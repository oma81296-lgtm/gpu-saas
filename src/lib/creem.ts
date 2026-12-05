import crypto from "node:crypto";
import { BRAND, CREDIT_PACKS } from "./brand";

const CREEM_SIGNED_REDIRECT_KEYS = new Set([
  "request_id",
  "checkout_id",
  "order_id",
  "customer_id",
  "subscription_id",
  "product_id",
]);

export type CreemCheckoutMode = "overlay" | "hosted";

export interface CreemCheckoutDetails {
  id: string;
  status?: string;
  product?: { id?: string; name?: string; price?: number };
  order?: { id?: string; amount?: number; status?: string };
  customer?: { id?: string; email?: string };
  metadata?: Record<string, string>;
}

function getCreemApiKey(): string {
  const apiKey = (process.env.CREEM_API_KEY || "").trim();
  if (!apiKey || apiKey === "creem_test_your_api_key_here") {
    throw new Error("CREEM_API_KEY is not configured on the server.");
  }
  return apiKey;
}

export function isCreemTestMode(): boolean {
  const apiKey = (process.env.CREEM_API_KEY || "").trim();
  if (apiKey.startsWith("creem_test_")) return true;
  if (apiKey.startsWith("creem_")) return false;
  const base = (
    process.env.CREEM_API_BASE_URL || "https://test-api.creem.io"
  ).toLowerCase();
  return base.includes("test-api.creem.io");
}

function getCreemBaseUrl(apiKey: string): string {
  const isTestKey = apiKey.startsWith("creem_test_");
  const defaultBase = isTestKey
    ? "https://test-api.creem.io"
    : "https://api.creem.io";
  const base = (process.env.CREEM_API_BASE_URL || defaultBase)
    .trim()
    .replace(/\/$/, "");
  const isTestBase = base.toLowerCase().includes("test-api.creem.io");

  if (isTestKey && !isTestBase) {
    throw new Error(
      "Creem configuration mismatch: test API key (creem_test_*) cannot be used with live CREEM_API_BASE_URL."
    );
  }
  if (!isTestKey && isTestBase) {
    throw new Error(
      "Creem configuration mismatch: live API key cannot be used with sandbox CREEM_API_BASE_URL (test-api.creem.io)."
    );
  }

  return base;
}

function resolveProductIdForPack(
  pack: (typeof CREDIT_PACKS)[number]
): string | null {
  const envId = (process.env[pack.envKey] || "").trim();
  if (envId) return envId;
  // Never fall back to hardcoded test-mode product IDs when running in live mode
  if (!isCreemTestMode()) return null;
  return pack.defaultProductId;
}

export function getCreditPack(packId: string) {
  const pack = CREDIT_PACKS.find((p) => p.id === packId);
  if (!pack) return null;
  const productId = resolveProductIdForPack(pack);
  if (!productId) {
    throw new Error(
      `Missing live Creem product ID environment variable: ${pack.envKey}`
    );
  }
  return { ...pack, productId };
}

export function getCreditPackByProductId(productId: string | undefined) {
  if (!productId) return null;
  for (const pack of CREDIT_PACKS) {
    const configuredId = resolveProductIdForPack(pack);
    if (configuredId && configuredId === productId) {
      return { ...pack, productId: configuredId };
    }
  }
  return null;
}

/**
 * Builds the canonical ledger `reference_id` for a Creem order top-up.
 * Always keyed strictly on Creem's `order.id` so `/api/billing/verify`,
 * `checkout.completed` webhooks, and refund/dispute lookups share the
 * exact same key and can never diverge into a double-credit.
 */
export function buildCreemOrderReferenceId(orderId: string): string {
  return `creem_order_${orderId.trim()}`;
}

/**
 * Resolves the authoritative credit pack from server-side configuration.
 * Matches `productId` first (cannot be spoofed via metadata), and falls back
 * to `packId` only if `productId` is absent. If both are present, they must agree.
 */
export function resolveAuthoritativeCreditPack(params: {
  productId?: string;
  packId?: string;
}) {
  const byProduct = getCreditPackByProductId(params.productId);
  const byPackId = params.packId ? getCreditPack(params.packId) : null;

  if (byProduct && byPackId && byProduct.id !== byPackId.id) {
    return null; // Mismatch between paid product and metadata pack_id
  }

  return byProduct || byPackId;
}

function normalizeHost(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    return new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//, "").split("/")[0];
  }
}

/**
 * Validates that a checkout URL returned by Creem is HTTPS and belongs to
 * Creem's official checkout domains (or an explicitly configured custom domain).
 */
export function isTrustedCreemCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const customHost = normalizeHost(
      process.env.CREEM_CHECKOUT_DOMAIN ||
        process.env.NEXT_PUBLIC_CREEM_CHECKOUT_DOMAIN ||
        ""
    );
    if (customHost && host === customHost) return true;
    return host === "creem.io" || host.endsWith(".creem.io");
  } catch {
    return false;
  }
}

export async function createCreemCheckout(params: {
  packId: string;
  userId: string;
  email: string;
  mode?: CreemCheckoutMode;
}): Promise<{
  checkoutUrl: string;
  checkoutId: string;
  mode: CreemCheckoutMode;
  packId: string;
}> {
  const apiKey = getCreemApiKey();
  const mode: CreemCheckoutMode = params.mode || "overlay";

  const pack = getCreditPack(params.packId);
  if (!pack) {
    throw new Error(`Invalid credit pack: ${params.packId}`);
  }

  const requestId = crypto.randomUUID();
  const payload: Record<string, unknown> = {
    product_id: pack.productId,
    request_id: requestId,
    customer: {
      email: params.email,
    },
    metadata: {
      user_id: params.userId,
      pack_id: pack.id,
      request_id: requestId,
      checkout_mode: mode,
    },
  };

  // In overlay mode, omit success_url so @creem_io/embed keeps the user in-app
  // and fires `onComplete` instead of navigating the top window away.
  if (mode === "hosted") {
    payload.success_url = `${BRAND.appUrl.replace(/\/$/, "")}/billing?status=success&pack=${pack.id}`;
  }

  const creemBase = getCreemBaseUrl(apiKey);
  const res = await fetch(`${creemBase}/v1/checkouts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json()) as {
    id?: string;
    checkout_url?: string;
    message?: string | string[];
  };

  if (!res.ok || !data.checkout_url) {
    const msg = Array.isArray(data.message)
      ? data.message.join(", ")
      : data.message;
    throw new Error(msg || `Creem checkout failed (${res.status})`);
  }

  if (!isTrustedCreemCheckoutUrl(data.checkout_url)) {
    throw new Error("Untrusted checkout URL returned by payment provider.");
  }

  return {
    checkoutUrl: data.checkout_url,
    checkoutId: data.id || "",
    mode,
    packId: pack.id,
  };
}

/**
 * Fetches an authoritative checkout session directly from Creem's API.
 * Used for server-side verification after overlay completion or delayed webhooks.
 */
export async function getCreemCheckout(
  checkoutId: string
): Promise<CreemCheckoutDetails | null> {
  const cleanId = checkoutId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) {
    return null;
  }

  const apiKey = getCreemApiKey();
  const creemBase = getCreemBaseUrl(apiKey);
  const res = await fetch(
    `${creemBase}/v1/checkouts?checkout_id=${encodeURIComponent(cleanId)}`,
    {
      method: "GET",
      headers: {
        "x-api-key": apiKey,
      },
      cache: "no-store",
    }
  );

  if (!res.ok) {
    return null;
  }

  return (await res.json()) as CreemCheckoutDetails;
}

/**
 * Verifies Creem webhook HMAC-SHA256 signature (`creem-signature` header).
 */
export function verifyCreemWebhookSignature(
  rawBody: string,
  signatureHeader: string | null
): boolean {
  const secret = (process.env.CREEM_WEBHOOK_SECRET || "").trim();
  if (!secret || !signatureHeader) return false;
  const computed = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  const expectedBuf = Buffer.from(computed, "utf8");
  const providedBuf = Buffer.from(signatureHeader.trim(), "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Verifies Creem's hosted-checkout redirect URL signature per official spec:
 * non-empty Creem redirect params in arrival order formatted as `key=value`,
 * joined with `|`, suffixed with `|salt=${apiKey}`, SHA-256 hex digest
 * compared in constant time. Custom app params (e.g. `status`, `pack`) are ignored.
 */
export function verifyCreemRedirectSignature(rawQueryString: string): boolean {
  let apiKey: string;
  try {
    apiKey = getCreemApiKey();
  } catch {
    return false;
  }

  const cleaned = rawQueryString.startsWith("?")
    ? rawQueryString.slice(1)
    : rawQueryString;
  const params = new URLSearchParams(cleaned);

  let providedSignature = "";
  const parts: string[] = [];

  for (const [key, value] of params.entries()) {
    if (key === "signature") {
      providedSignature = value.trim();
      continue;
    }
    if (!CREEM_SIGNED_REDIRECT_KEYS.has(key)) {
      continue;
    }
    if (!value || value === "null" || value === "undefined") {
      continue;
    }
    parts.push(`${key}=${value}`);
  }

  if (!providedSignature || parts.length === 0) return false;
  parts.push(`salt=${apiKey}`);

  const computed = crypto
    .createHash("sha256")
    .update(parts.join("|"), "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(computed, "utf8");
  const providedBuf = Buffer.from(providedSignature, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
