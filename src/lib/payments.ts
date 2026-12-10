import { createKelviqCheckout } from "./kelviq";
import type { PaymentProvider } from "./payment-provider";

export interface CheckoutSessionResult {
  checkoutUrl: string;
  checkoutId: string;
  amountUsd: number;
  provider: PaymentProvider;
}

/**
 * Creates a hosted Kelviq checkout session for prepaid GPU compute credits.
 */
export async function createPaymentCheckout(params: {
  amountUsd: number;
  userId: string;
  email: string;
  countryCode?: string | null;
  ipAddress?: string | null;
}): Promise<CheckoutSessionResult> {
  return createKelviqCheckout(params);
}
