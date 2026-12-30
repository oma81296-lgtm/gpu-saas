import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Gauge,
  HardDrive,
  Lock,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  BRAND,
  TOPUP_PRESETS,
  formatUsd,
  getTopUpLimits,
} from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import { fetchPublicNodes } from "@/lib/lium/client";
import { getActivePaymentProviderInfo } from "@/lib/payment-provider";
import {
  buildMarketplaceNodes,
  computeStorageMonthlyRateUsd,
  getActivePricingRules,
} from "@/lib/pricing";
import { LandingHeader } from "@/components/landing-header";
import {
  LandingAccountCta,
  LandingTopUpCta,
} from "@/components/landing-interactive";
import {
  PricingGpuTable,
  type PricingGpuModelRow,
} from "@/components/pricing-table";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/json-ld";
import { buildAbsoluteUrl, buildPageMetadata } from "@/lib/seo";
import { buttonVariants } from "@/components/ui/button-variants";
import { Badge, Card } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const revalidate = 60;

export function generateMetadata(): Metadata {
  const { minUsd, maxUsd } = getTopUpLimits();
  return buildPageMetadata({
    title: `GPU Cloud Pricing — Per-Second Prepaid Rates | ${BRAND.name}`,
    description: `Transparent per-second prepaid NVIDIA GPU pricing on ${BRAND.name}. Top up $${minUsd}–$${maxUsd.toLocaleString()}, pay only for exact seconds used, with automatic stop protection at $0.`,
    path: "/pricing",
  });
}

interface PricingData {
  rows: PricingGpuModelRow[];
  storageMonthlyPerGbUsd: number;
}

async function getPricingData(): Promise<PricingData> {
  try {
    const [feed, rules] = await Promise.all([
      fetchPublicNodes(),
      getActivePricingRules(),
    ]);
    const nodes = buildMarketplaceNodes(feed.nodes || [], rules);
    const byModel = new Map<
      string,
      {
        gpuModel: string;
        vramPerGpuGb: number;
        minPricePerGpuHr: number;
        maxPricePerGpuHr: number;
        availableGpus: number;
        gpuCounts: Set<number>;
      }
    >();

    for (const node of nodes) {
      const key = node.gpuModel.trim();
      const existing = byModel.get(key);
      if (!existing) {
        byModel.set(key, {
          gpuModel: key,
          vramPerGpuGb: node.vramPerGpuGb,
          minPricePerGpuHr: node.retailPricePerGpuHr,
          maxPricePerGpuHr: node.retailPricePerGpuHr,
          availableGpus: node.availableGpuCount,
          gpuCounts: new Set([node.gpuCount]),
        });
      } else {
        existing.vramPerGpuGb = Math.max(
          existing.vramPerGpuGb,
          node.vramPerGpuGb
        );
        existing.minPricePerGpuHr = Math.min(
          existing.minPricePerGpuHr,
          node.retailPricePerGpuHr
        );
        existing.maxPricePerGpuHr = Math.max(
          existing.maxPricePerGpuHr,
          node.retailPricePerGpuHr
        );
        existing.availableGpus += node.availableGpuCount;
        existing.gpuCounts.add(node.gpuCount);
      }
    }

    const rows: PricingGpuModelRow[] = Array.from(byModel.values())
      .map((entry) => ({
        gpuModel: entry.gpuModel,
        vramPerGpuGb: entry.vramPerGpuGb,
        minPricePerGpuHr: entry.minPricePerGpuHr,
        maxPricePerGpuHr: entry.maxPricePerGpuHr,
        availableGpus: entry.availableGpus,
        gpuCounts: Array.from(entry.gpuCounts).sort((a, b) => a - b),
      }))
      .sort((a, b) => a.minPricePerGpuHr - b.minPricePerGpuHr);

    return {
      rows,
      storageMonthlyPerGbUsd: computeStorageMonthlyRateUsd(rules),
    };
  } catch {
    return {
      rows: [],
      storageMonthlyPerGbUsd: 0.0438,
    };
  }
}

function PricingTableSkeleton() {
  return (
    <Card className="overflow-hidden border-zinc-800/90">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-3.5">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-7 w-44" />
      </div>
      <div className="divide-y divide-zinc-800/70">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-4 px-5 py-4"
          >
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    </Card>
  );
}

async function GpuRatesAndStorageSection() {
  const { rows, storageMonthlyPerGbUsd } = await getPricingData();

  const lowPrice =
    rows.length > 0
      ? Math.min(...rows.map((r) => r.minPricePerGpuHr))
      : undefined;
  const highPrice =
    rows.length > 0
      ? Math.max(...rows.map((r) => r.maxPricePerGpuHr))
      : undefined;

  const pricingJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: buildAbsoluteUrl("/"),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Pricing",
            item: buildAbsoluteUrl("/pricing"),
          },
        ],
      },
      ...(lowPrice !== undefined && highPrice !== undefined
        ? [
            {
              "@type": "Product",
              name: `${BRAND.name} On-Demand NVIDIA Cloud GPUs`,
              description:
                "Dedicated Secure-tier NVIDIA GPU pods metered per second on a strict prepaid credit wallet.",
              brand: {
                "@type": "Brand",
                name: BRAND.name,
              },
              url: buildAbsoluteUrl("/pricing"),
              offers: {
                "@type": "AggregateOffer",
                priceCurrency: "USD",
                lowPrice: lowPrice.toFixed(2),
                highPrice: highPrice.toFixed(2),
                offerCount: rows.length,
                availability: "https://schema.org/InStock",
              },
            },
          ]
        : []),
    ],
  };

  return (
    <>
      <JsonLd data={pricingJsonLd} />
      {/* GPU Hourly Rates Table */}
      <section className="mt-14" aria-labelledby="gpu-rates-heading">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
          <div className="space-y-1">
            <h2
              id="gpu-rates-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              GPU Hourly Rates
            </h2>
            <p className="text-sm text-zinc-400">
              Dedicated Secure-tier hosts, metered per second. Rates reflect
              current available nodes.
            </p>
          </div>
          <Link
            href="/browse"
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
          >
            Open full GPU inventory
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <PricingGpuTable rows={rows} />
      </section>

      {/* Transparent Cost Breakdown */}
      <section className="mt-20" aria-labelledby="breakdown-heading">
        <div className="max-w-2xl space-y-2 mb-8">
          <h2
            id="breakdown-heading"
            className="text-xl font-bold tracking-tight text-white sm:text-2xl"
          >
            What you pay for — and what&apos;s included
          </h2>
          <p className="text-sm text-zinc-400">
            No hidden seat fees, no monthly subscriptions, and no surprise
            overages.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <Card className="p-6 space-y-3 border-zinc-800/90">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Cpu className="h-5 w-5" />
            </div>
            <h3 className="text-base font-semibold text-white">
              Dedicated GPU Compute
            </h3>
            <p className="text-sm leading-relaxed text-zinc-400">
              Metered per second at the exact hourly rate displayed before
              launch. Billing starts when your pod is ready and stops the second
              you terminate it.
            </p>
          </Card>

          <Card className="p-6 space-y-3 border-zinc-800/90">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
              <HardDrive className="h-5 w-5" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-white">
                Volumes &amp; Backups
              </h3>
              <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                {formatUsd(storageMonthlyPerGbUsd, 3)}/GB/mo
              </span>
            </div>
            <p className="text-sm leading-relaxed text-zinc-400">
              Optional persistent storage and pod backup snapshots are billed
              pro-rata by capacity so your model weights and datasets persist
              across pod restarts.
            </p>
          </Card>

          <Card className="p-6 space-y-3 border-zinc-800/90">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
              <Terminal className="h-5 w-5" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-white">
                Platform &amp; MCP Access
              </h3>
              <span className="font-mono text-xs font-semibold text-emerald-400">
                Included
              </span>
            </div>
            <p className="text-sm leading-relaxed text-zinc-400">
              Root SSH access, exposed HTTP/Jupyter ports, one-click AI
              templates, Remote MCP server, and personal MCP API keys are
              included at no extra cost.
            </p>
          </Card>
        </div>
      </section>
    </>
  );
}

function buildPricingFaqs(
  minUsd: number,
  maxUsd: number,
  paymentProviderName: string
) {
  return [
    {
      q: "How does per-second billing work?",
      a: "Each pod's hourly rate is divided down to the second and deducted from your prepaid wallet while the pod is running. You only pay for the exact duration your compute is active.",
    },
    {
      q: "What happens when my wallet reaches $0?",
      a: "You receive low-balance warnings ahead of time. If your balance reaches $0, running pods are stopped automatically so you can never accumulate a postpaid bill.",
    },
    {
      q: "Can I top up a custom amount instead of a preset?",
      a: `Yes. Inside the Billing page you can add any custom amount between $${minUsd} and $${maxUsd.toLocaleString()}, or pick one of the quick presets above.`,
    },
    {
      q: "Are taxes included in the listed prices?",
      a: `Listed GPU rates and credit packs are tax-exclusive. Applicable sales tax or VAT is calculated and collected at checkout by our Merchant of Record, ${paymentProviderName}.`,
    },
  ] as const;
}

export default function PricingPage() {
  const docsLink = getDocsHref("/");
  const paymentProvider = getActivePaymentProviderInfo();
  const { minUsd, maxUsd } = getTopUpLimits();
  const pricingFaqs = buildPricingFaqs(minUsd, maxUsd, paymentProvider.name);
  const availablePresets = TOPUP_PRESETS.filter(
    (preset) => preset.usd >= minUsd && preset.usd <= maxUsd
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <LandingHeader docsHref={docsLink.href} docsExternal={docsLink.external} />

      <main className="mx-auto max-w-7xl px-4 pt-12 pb-20 sm:px-6 lg:px-8 lg:pt-16 lg:pb-24">
        {/* Hero */}
        <section
          aria-labelledby="pricing-page-heading"
          className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 px-6 py-12 sm:px-10 sm:py-14 lg:px-14"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-cyan-500/8 blur-3xl"
          />

          <div className="relative max-w-3xl space-y-5">
            <h1
              id="pricing-page-heading"
              className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:leading-[1.1]"
            >
              Simple, prepaid GPU pricing
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              Fund your wallet with any amount from ${minUsd} to $
              {maxUsd.toLocaleString()} and pay only for the exact seconds your
              GPU runs. No subscriptions, no minimum commitments, and automatic
              stop protection at $0.
            </p>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-2 text-xs font-medium text-zinc-400">
              <span className="inline-flex items-center gap-2">
                <Gauge className="h-3.5 w-3.5 text-emerald-400" />
                Per-second metering
              </span>
              <span className="inline-flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-emerald-400" />
                Auto-stop at $0
              </span>
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Dedicated Secure-tier hosts
              </span>
            </div>
          </div>
        </section>

        {/* Live GPU Rates Table + Storage & Platform Cost Breakdown */}
        <Suspense fallback={<PricingTableSkeleton />}>
          <GpuRatesAndStorageSection />
        </Suspense>

        {/* Prepaid Credit Packs */}
        <section
          id="credits"
          className="mt-20 scroll-mt-24"
          aria-labelledby="credit-packs-heading"
        >
          <div className="max-w-2xl space-y-2 mb-8">
            <h2
              id="credit-packs-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Prepaid Credit Packs
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Start with a preset below or enter any custom amount (${minUsd}–$
              {maxUsd.toLocaleString()}) in your Billing dashboard. Payments and
              applicable taxes are handled by{" "}
              <strong className="font-medium text-zinc-200">
                {paymentProvider.name}
              </strong>{" "}
              (Merchant of Record). Listed prices are tax-exclusive — see our{" "}
              <Link
                href="/refunds"
                className="text-emerald-400 hover:underline"
              >
                Refund Policy
              </Link>
              .
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {availablePresets.map((preset) => {
              const isPopular = "popular" in preset && preset.popular;
              return (
                <Card
                  key={preset.usd}
                  className={cn(
                    "p-5 flex flex-col justify-between gap-5",
                    isPopular && "border-emerald-500/50 bg-zinc-900/80"
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        {preset.tier}
                      </span>
                      {isPopular && (
                        <Badge variant="emerald" className="text-[11px]">
                          Popular
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-3xl font-bold text-white tabular-nums">
                      {formatUsd(preset.usd, 0)}
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {preset.description}
                    </p>
                  </div>

                  <div className="space-y-2 pt-3 border-t border-zinc-800/80">
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span>Per-second metering</span>
                    </div>
                    <LandingTopUpCta
                      usd={preset.usd}
                      tier={preset.tier}
                      isPopular={Boolean(isPopular)}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Billing FAQ */}
        <section className="mt-20" aria-labelledby="pricing-faq-heading">
          <div className="max-w-2xl space-y-2 mb-8">
            <h2
              id="pricing-faq-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Billing questions
            </h2>
            <p className="text-sm text-zinc-400">
              Clear answers on metering, taxes, and prepaid credits.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {pricingFaqs.map((item) => (
              <Card key={item.q} className="p-5 space-y-2 border-zinc-800/90">
                <h3 className="text-sm font-semibold text-white">{item.q}</h3>
                <p className="text-sm leading-relaxed text-zinc-400">
                  {item.a}
                </p>
              </Card>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section
          className="mt-20 text-center"
          aria-labelledby="pricing-cta-heading"
        >
          <Card className="p-8 sm:p-10 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-4">
            <h2
              id="pricing-cta-heading"
              className="text-2xl font-bold tracking-tight text-white"
            >
              Ready to deploy a GPU pod?
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400">
              Create a free account, pick an available Secure-tier node, and
              launch with root SSH or Remote MCP.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <LandingAccountCta
                variant="default"
                size="lg"
                signedOutLabel="Create Free Account"
                signedInLabel="Go to Console"
                showArrow
              />
              <Link
                href="/browse"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Browse GPUs
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
