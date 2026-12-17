import { createKelviqCheckout } from "./kelviq";
import { createWhopCheckout } from "./whop";
import {
  getActivePaymentProvider,
  type PaymentProvider,
} from "./payment-provider";

export interface CheckoutSessionResult {
  checkoutUrl: string;
  checkoutId: string;
  amountUsd: number;
  provider: PaymentProvider;
}

/**
 * Creates a hosted checkout session using whichever payment processor is
 * active in `.env.local` (`NEXT_PUBLIC_PAYMENT_PROVIDER=whop | kelviq`).
 */
export async function createPaymentCheckout(params: {
  amountUsd: number;
  userId: string;
  email: string;
  countryCode?: string | null;
  ipAddress?: string | null;
}): Promise<CheckoutSessionResult> {
  const provider = getActivePaymentProvider();

  if (provider === "whop") {
    return createWhopCheckout({
      amountUsd: params.amountUsd,
      userId: params.userId,
      email: params.email,
    });
  }

  return createKelviqCheckout(params);
}
