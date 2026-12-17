export type PaymentProvider = "kelviq" | "whop";

export interface PaymentProviderInfo {
  id: PaymentProvider;
  name: string;
  domain: string;
  url: string;
}

export const PAYMENT_PROVIDERS: Record<PaymentProvider, PaymentProviderInfo> = {
  kelviq: {
    id: "kelviq",
    name: "Kelviq",
    domain: "kelviq.com",
    url: "https://kelviq.com",
  },
  whop: {
    id: "whop",
    name: "Whop",
    domain: "whop.com",
    url: "https://whop.com",
  },
};

export function parsePaymentProvider(
  raw: string | undefined | null
): PaymentProvider {
  const normalized = (raw || "").trim().toLowerCase();
  if (normalized === "whop") return "whop";
  return "kelviq";
}

/**
 * Returns the active payment processor controlled via `.env.local`:
 * `NEXT_PUBLIC_PAYMENT_PROVIDER=whop | kelviq` (defaults to `"kelviq"`).
 */
export function getActivePaymentProvider(): PaymentProvider {
  return parsePaymentProvider(
    process.env.NEXT_PUBLIC_PAYMENT_PROVIDER || process.env.PAYMENT_PROVIDER
  );
}

export function getActivePaymentProviderInfo(): PaymentProviderInfo {
  return PAYMENT_PROVIDERS[getActivePaymentProvider()];
}

/**
 * Validates that a hosted checkout or billing portal URL is HTTPS and belongs
 * to the expected payment provider's official domains.
 */
export function isTrustedCheckoutUrl(
  rawUrl: string,
  provider: PaymentProvider = getActivePaymentProvider()
): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();

    if (provider === "whop") {
      return host === "whop.com" || host.endsWith(".whop.com");
    }

    return host === "kelviq.com" || host.endsWith(".kelviq.com");
  } catch {
    return false;
  }
}
