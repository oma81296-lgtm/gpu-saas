export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || "VoltGPU",
  tagline:
    process.env.NEXT_PUBLIC_BRAND_TAGLINE ||
    "On-Demand Secure NVIDIA GPUs, Billed Per Second",
  appUrl: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  supportEmail:
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@voltgpu.cloud",
} as const;

export const MICRO_USD_PER_USD = 1_000_000;

export function usdToMicroUsd(usd: number): number {
  return Math.round(usd * MICRO_USD_PER_USD);
}

export function microUsdToUsd(microUsd: number): number {
  return microUsd / MICRO_USD_PER_USD;
}

export function formatUsd(usd: number, decimals = 2): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(usd);
}

export function formatMicroUsd(microUsd: number, decimals = 2): string {
  return formatUsd(microUsdToUsd(microUsd), decimals);
}

function parsePositiveIntEnv(
  value: string | undefined,
  fallback: number
): number {
  if (!value) return fallback;
  const parsed = Number(value.trim());
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return parsed;
}

const parsedTopUpMinUsd = parsePositiveIntEnv(
  process.env.NEXT_PUBLIC_TOPUP_MIN_USD,
  5
);
const parsedTopUpMaxUsd = parsePositiveIntEnv(
  process.env.NEXT_PUBLIC_TOPUP_MAX_USD,
  1000
);

export const TOPUP_MIN_USD = Math.min(parsedTopUpMinUsd, parsedTopUpMaxUsd);
export const TOPUP_MAX_USD = Math.max(parsedTopUpMinUsd, parsedTopUpMaxUsd);
export const TOPUP_DEFAULT_USD = Math.min(
  TOPUP_MAX_USD,
  Math.max(
    TOPUP_MIN_USD,
    parsePositiveIntEnv(process.env.NEXT_PUBLIC_TOPUP_DEFAULT_USD, 25)
  )
);

export const TOPUP_PRESETS = [
  {
    usd: 10,
    label: "$10",
    tier: "Starter",
    description: "~18 hrs on RTX 4090 or ~4 hrs on H100",
  },
  {
    usd: 25,
    label: "$25",
    tier: "Builder",
    description: "Great for fine-tuning & dev experiments",
    popular: true,
  },
  {
    usd: 50,
    label: "$50",
    tier: "Pro",
    description: "Multi-GPU training & sustained inference",
  },
  {
    usd: 100,
    label: "$100",
    tier: "Scale",
    description: "High-throughput clusters & production workloads",
  },
  {
    usd: 250,
    label: "$250",
    tier: "Team",
    description: "Extended multi-node runs & team credit balance",
  },
] as const;
