export type PaymentProvider = "kelviq";

export interface PaymentProviderInfo {
  id: PaymentProvider;
  name: string;
  domain: string;
  url: string;
}

export const PAYMENT_PROVIDER_INFO: PaymentProviderInfo = {
  id: "kelviq",
  name: "Kelviq",
  domain: "kelviq.com",
  url: "https://kelviq.com",
};

export function getActivePaymentProvider(): PaymentProvider {
  return "kelviq";
}

export function getActivePaymentProviderInfo(): PaymentProviderInfo {
  return PAYMENT_PROVIDER_INFO;
}

/**
 * Validates that a hosted checkout URL is HTTPS and belongs to Kelviq's
 * official checkout domains (`kelviq.com` or `*.kelviq.com`).
 */
export function isTrustedCheckoutUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "kelviq.com" || host.endsWith(".kelviq.com");
  } catch {
    return false;
  }
}
