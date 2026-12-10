import { product, plan } from "@kelviq/cli/config";

export const voltgpuPrepaidCredits = product({
  identifier: "voltgpu-prepaid-credits",
  name: "VoltGPU Prepaid Credits",
  description:
    "Prepaid GPU compute credits for VoltGPU Secure-tier NVIDIA GPU containers, billed per second.",
  taxCode: "saas",
});

export const prepaidCreditsPlan = plan({
  identifier: "prepaid-credits",
  name: "Prepaid GPU Credits",
  description:
    "One-time prepaid GPU compute credit top-up ($5–$1,000 USD). Billed per second with no subscriptions.",
  product: "voltgpu-prepaid-credits",
  isVisible: true,
  prices: [
    {
      priceType: "PAID",
      currency: "USD",
      freeTrial: false,
      trialPeriod: 0,
      enabled: true,
      taxBehavior: "EXCLUSIVE",
      chargeCatalogPrice: [
        {
          feature: null,
          priceModel: "FLAT",
          paymentType: "ADVANCE_COMMITMENT",
          reset: "NEVER",
          charges: [
            {
              chargePeriod: "ONE_TIME",
              priceData: { amount: 25 },
            },
          ],
        },
      ],
    },
  ],
});
