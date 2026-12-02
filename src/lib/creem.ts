import crypto from "node:crypto";
import { BRAND, CREDIT_PACKS } from "./brand";

const CREEM_BASE = (
  process.env.CREEM_API_BASE_URL || "https://test-api.creem.io"
).replace(/\/$/, "");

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

export function getCreditPack(packId: string) {
  const pack = CREDIT_PACKS.find((p) => p.id === packId);
  if (!pack) return null;
  const productId = process.env[pack.envKey] || pack.defaultProductId;
  return { ...pack, productId };
}

export function getCreditPackByProductId(productId: string | undefined) {
  if (!productId) return null;
  for (const pack of CREDIT_PACKS) {
    const configuredId = process.env[pack.envKey] || pack.defaultProductId;
    if (configuredId === productId) {
      return { ...pack, productId: configuredId };
    }
  }
  return null;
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

/**
 * Validates that a checkout URL returned by Creem is HTTPS and belongs to
 * Creem's official checkout domains (or an explicitly configured custom domain).
 */
export function isTrustedCreemCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const customHost = (process.env.CREEM_CHECKOUT_DOMAIN || "")
      .trim()
      .toLowerCase();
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

  const res = await fetch(`${CREEM_BASE}/v1/checkouts`, {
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
  const res = await fetch(
    `${CREEM_BASE}/v1/checkouts?checkout_id=${encodeURIComponent(cleanId)}`,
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
 * non-empty params in arrival order (excluding `signature`), joined with `|`,
 * suffixed with `|salt=${apiKey}`, SHA-256 hex digest compared in constant time.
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
    if (!value || value === "null" || value === "undefined") {
      continue;
    }
    parts.push(value);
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
