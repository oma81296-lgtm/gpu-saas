import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  HardDrive,
  KeyRound,
  Lock,
  Rocket,
  Terminal,
  Wallet,
  Zap,
} from "lucide-react";
import {
  BRAND,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  TOPUP_PRESETS,
  formatUsd,
} from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import { findGpuCatalogEntryByModel } from "@/lib/gpu-catalog";
import { getActivePaymentProviderInfo } from "@/lib/payment-provider";
import { fetchPublicNodes } from "@/lib/lium/client";
import { buildMarketplaceNodes, getActivePricingRules } from "@/lib/pricing";
import { Badge, Card } from "@/components/ui/primitives";
import { buttonVariants } from "@/components/ui/button-variants";
import { Skeleton } from "@/components/ui/skeleton";
import { LandingHeader } from "@/components/landing-header";
import { CUSTOM_DOCKER_ENABLED } from "@/lib/features";
import { LandingHero } from "@/components/landing-hero";
import {
  LandingAccountCta,
  LandingFaqSection,
  LandingQuickstartCard,
  LandingTopUpCta,
} from "@/components/landing-interactive";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/json-ld";
import { LANDING_FAQ_ITEMS, buildPageMetadata, getBaseUrl } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const revalidate = 60;

export const metadata: Metadata = buildPageMetadata({
  title: `${BRAND.name} — ${BRAND.tagline}`,
  description:
    "Deploy dedicated Secure-tier NVIDIA H100, H200, B200, and RTX 4090/5090 GPU pods with one-click AI templates, native MCP automation, and per-second prepaid billing.",
  path: "/",
});

interface StartingGpuModel {
  gpuModel: string;
  minPrice: number;
  vramGb: number;
  count: number;
}

const FLAGSHIP_GPU_PATTERNS = [
  "b200",
  "h200",
  "h100",
  "a100",
  "l40s",
  "rtx 5090",
  "rtx 4090",
];

function selectFeaturedModels(models: StartingGpuModel[]): StartingGpuModel[] {
  if (models.length <= 6) {
    return [...models].sort((a, b) => a.minPrice - b.minPrice);
  }

  const byPrice = [...models].sort((a, b) => a.minPrice - b.minPrice);
  const selected = new Map<string, StartingGpuModel>();

  // Guarantee up to 2 lowest-cost entry options
  for (const m of byPrice.slice(0, 2)) {
    selected.set(m.gpuModel, m);
  }

  // Pull in flagship / high-demand GPUs so they aren't crowded out
  for (const pattern of FLAGSHIP_GPU_PATTERNS) {
    if (selected.size >= 6) break;
    const match = byPrice.find(
      (m) =>
        !selected.has(m.gpuModel) &&
        m.gpuModel.toLowerCase().includes(pattern)
    );
    if (match) {
      selected.set(match.gpuModel, match);
    }
  }

  // Fill remaining slots with the next most affordable models
  for (const m of byPrice) {
    if (selected.size >= 6) break;
    if (!selected.has(m.gpuModel)) {
      selected.set(m.gpuModel, m);
    }
  }

  return Array.from(selected.values()).sort((a, b) => a.minPrice - b.minPrice);
}

async function getStartingPrices(): Promise<StartingGpuModel[]> {
  try {
    const [feed, rules] = await Promise.all([
      fetchPublicNodes(),
      getActivePricingRules(),
    ]);
    const nodes = buildMarketplaceNodes(feed.nodes || [], rules);
    const byModel = new Map<string, StartingGpuModel>();
    for (const n of nodes) {
      const existing = byModel.get(n.gpuModel);
      if (!existing) {
        byModel.set(n.gpuModel, {
          gpuModel: n.gpuModel,
          minPrice: n.retailPricePerGpuHr,
          vramGb: n.vramPerGpuGb,
          count: n.availableGpuCount,
        });
      } else {
        existing.minPrice = Math.min(existing.minPrice, n.retailPricePerGpuHr);
        existing.count += n.availableGpuCount;
      }
    }
    return selectFeaturedModels(Array.from(byModel.values()));
  } catch {
    return [];
  }
}

function LiveInventorySkeleton() {
  return (
    <section className="mt-16" aria-label="Loading available GPU inventory">
      <div className="flex items-center justify-between mb-4">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-4 w-28" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Card key={idx} className="p-5 flex items-center justify-between">
            <div className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-3.5 w-40" />
            </div>
            <div className="space-y-1.5 text-right">
              <Skeleton className="h-6 w-16 ml-auto" />
              <Skeleton className="h-3 w-16 ml-auto" />
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}

async function LiveInventorySection() {
  const models = await getStartingPrices();

  return (
    <section className="mt-16" aria-labelledby="live-inventory-heading">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <span
            className="inline-block h-2 w-2 rounded-full bg-emerald-400"
            aria-hidden="true"
          />
          <h2
            id="live-inventory-heading"
            className="text-sm font-medium uppercase tracking-wider text-zinc-400"
          >
            Available Now
          </h2>
        </div>
        <Link
          href="/browse"
          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
        >
          View all nodes
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {models.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {models.map((m) => {
            const catalogEntry = findGpuCatalogEntryByModel(m.gpuModel);
            const targetHref = catalogEntry
              ? `/gpus/${catalogEntry.slug}`
              : `/browse?gpu=${encodeURIComponent(m.gpuModel)}`;
            return (
            <Link
              key={m.gpuModel}
              href={targetHref}
              className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
            >
              <Card className="p-5 flex items-center justify-between border-zinc-800/90 transition-all group-hover:border-emerald-500/50 group-hover:bg-zinc-900/90">
                <div className="min-w-0 pr-3">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="truncate font-semibold text-white group-hover:text-emerald-300 transition-colors">
                      {m.gpuModel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">
                    {m.vramGb} GB VRAM • {m.count}{" "}
                    {m.count === 1 ? "GPU" : "GPUs"} available
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums">
                    {formatUsd(m.minPrice)}
                  </div>
                  <div className="text-[11px] text-zinc-500">per GPU / hr</div>
                </div>
              </Card>
            </Link>
            );
          })}
        </div>
      ) : (
        <Card className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              Real-time Secure-tier GPU availability
            </p>
            <p className="text-xs text-zinc-400">
              Browse the marketplace to inspect current NVIDIA H100, H200,
              B200, and RTX 4090/5090 pricing and availability.
            </p>
          </div>
          <Link
            href="/browse"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Browse GPUs
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Card>
      )}
    </section>
  );
}

export default function HomePage() {
  const docsLink = getDocsHref("/");
  const baseUrl = getBaseUrl();

  const homeJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${baseUrl}/#organization`,
        name: BRAND.name,
        url: baseUrl,
        logo: `${baseUrl}/logo.svg`,
        contactPoint: {
          "@type": "ContactPoint",
          email: BRAND.supportEmail,
          contactType: "customer support",
        },
      },
      {
        "@type": "WebSite",
        "@id": `${baseUrl}/#website`,
        name: BRAND.name,
        url: baseUrl,
        description:
          "On-demand dedicated Secure-tier NVIDIA H100, H200, B200, and RTX 4090/5090 GPU pods with one-click AI apps, Remote MCP server, and per-second prepaid billing.",
        publisher: {
          "@id": `${baseUrl}/#organization`,
        },
      },
      {
        "@type": "FAQPage",
        mainEntity: LANDING_FAQ_ITEMS.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
      },
    ],
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <JsonLd data={homeJsonLd} />
      <LandingHeader docsHref={docsLink.href} docsExternal={docsLink.external} />

      <LandingHero />

      <main className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8 lg:pb-24">
        {/* Live Pricing Ticker (streamed via Suspense) */}
        <Suspense fallback={<LiveInventorySkeleton />}>
          <LiveInventorySection />
        </Suspense>

        {/* Core Capabilities */}
        <section className="mt-24" aria-labelledby="features-heading">
          <div className="max-w-2xl space-y-2 mb-8">
            <h2
              id="features-heading"
              className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
            >
              Everything you need to run AI workloads
            </h2>
            <p className="text-sm text-zinc-400 sm:text-base">
              Built for ML engineers, indie researchers, and automated agents
              that need predictable costs and full root access.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            <Card className="p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <Rocket className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                {CUSTOM_DOCKER_ENABLED
                  ? "One-Click AI Apps & Custom Docker"
                  : "One-Click AI & ML Templates"}
              </h3>
              <p className="text-sm text-zinc-400">
                {CUSTOM_DOCKER_ENABLED
                  ? "Start PyTorch, JupyterLab, vLLM, CUDA, or Ollama instantly—or pass any custom Docker image, environment variables, and ports."
                  : "Start PyTorch, JupyterLab, vLLM, CUDA, or Ollama instantly with pre-configured environments, root SSH, and exposed HTTP ports."}
              </p>
            </Card>

            <Card className="p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                <Lock className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                Strict Prepaid Control
              </h3>
              <p className="text-sm text-zinc-400">
                Fund your wallet with any prepaid amount (${TOPUP_MIN_USD}–$
                {TOPUP_MAX_USD.toLocaleString()}), metered per second with
                automatic low-balance warnings and auto-stop at $0.
              </p>
            </Card>

            <Card className="p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
                <Terminal className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                Full Pod Lifecycle Controls
              </h3>
              <p className="text-sm text-zinc-400">
                Manage SSH keys, copy direct SSH commands, open Jupyter/HTTP
                endpoints, reboot containers, and trigger GPU resets.
              </p>
            </Card>

            <Card className="p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
                <HardDrive className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                Persistent Volumes &amp; Backups
              </h3>
              <p className="text-sm text-zinc-400">
                Keep model weights, datasets, and checkpoints across pod
                restarts with attachable volumes and on-demand pod backups.
              </p>
            </Card>

            <Card className="p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <Bot className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                Native MCP Server for AI Agents
              </h3>
              <p className="text-sm text-zinc-400">
                Connect Claude, Cursor, or custom agents over OAuth MCP to quote
                GPUs, deploy pods, run commands, and monitor utilization.
              </p>
            </Card>

            <Card className="p-6 space-y-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                <KeyRound className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                Personal MCP Keys &amp; OAuth 2.1
              </h3>
              <p className="text-sm text-zinc-400">
                Authenticate MCP clients seamlessly via OAuth 2.1 or personal
                bearer keys with configurable expiration and one-click
                revocation.
              </p>
            </Card>
          </div>
        </section>

        {/* How It Works */}
        <section className="mt-24" aria-labelledby="how-it-works-heading">
          <div className="text-center max-w-2xl mx-auto space-y-2 mb-10">
            <h2
              id="how-it-works-heading"
              className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
            >
              From zero to root SSH in under a minute
            </h2>
            <p className="text-sm text-zinc-400 sm:text-base">
              No sales calls, no quota approval delays, and no runaway postpaid
              bills.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {[
              {
                step: "01",
                icon: Wallet,
                title: "Top up prepaid credits",
                body: `Add $${TOPUP_MIN_USD}–$${TOPUP_MAX_USD.toLocaleString()} in prepaid credits to your wallet. Billing stops automatically if your balance reaches $0.`,
              },
              {
                step: "02",
                icon: Cpu,
                title: "Pick a Secure-tier GPU",
                body: "Filter H100, H200, B200, and RTX 4090/5090 nodes by VRAM, price, and reliability score.",
              },
              {
                step: "03",
                icon: Zap,
                title: "Connect via SSH, HTTP, or MCP",
                body: "SSH directly into your pod, open JupyterLab or vLLM endpoints, or let your AI agent manage pods via MCP.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.step} className="p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-emerald-400">
                      STEP {item.step}
                    </span>
                    <Icon className="h-4 w-4 text-zinc-400" />
                  </div>
                  <h3 className="text-base font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="text-sm text-zinc-400">{item.body}</p>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Prepaid Credit Packs */}
        <section
          id="pricing"
          className="mt-24 scroll-mt-24"
          aria-labelledby="pricing-heading"
        >
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div className="max-w-2xl space-y-2">
              <h2
                id="pricing-heading"
                className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
              >
                Flexible prepaid GPU credits
              </h2>
              <p className="text-sm text-zinc-400 sm:text-base">
                Top up any custom amount from ${TOPUP_MIN_USD} to $
                {TOPUP_MAX_USD.toLocaleString()} or start with a quick preset.
                Pay only for exact seconds used—no subscriptions, no minimum
                commitments, and automatic stop protection at $0. Payments and
                applicable taxes are processed by our Merchant of Record,{" "}
                <strong className="text-zinc-200 font-medium">
                  {getActivePaymentProviderInfo().name}
                </strong>{" "}
                (prices are tax-exclusive; see our{" "}
                <Link href="/refunds" className="text-emerald-400 hover:underline">
                  Refund Policy
                </Link>
                ).
              </p>
            </div>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              View full pricing &amp; GPU rates
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TOPUP_PRESETS.slice(0, 4).map((preset) => {
              const isPopular = "popular" in preset && preset.popular;
              return (
                <Card
                  key={preset.usd}
                  className={cn(
                    "p-6 flex flex-col justify-between gap-5",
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
                  <div className="space-y-2 pt-2 border-t border-zinc-800/80">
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

        {/* Developer & AI Agent Workflow */}
        <section
          id="developers"
          className="mt-24 scroll-mt-24"
          aria-labelledby="developers-heading"
        >
          <Card className="p-6 sm:p-8 lg:p-10 grid grid-cols-1 gap-8 lg:grid-cols-2 items-center">
            <div className="space-y-4">
              <Badge variant="cyan" className="text-xs">
                <Bot className="h-3.5 w-3.5" />
                Developer &amp; Agent Ready
              </Badge>
              <h2
                id="developers-heading"
                className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
              >
                Control your GPU fleet directly from your AI agent
              </h2>
              <p className="text-sm text-zinc-400 leading-relaxed sm:text-base">
                {BRAND.name} ships with a standards-compliant Remote MCP server
                and machine-readable documentation at{" "}
                <code className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                  /llms.txt
                </code>{" "}
                so coding agents like Claude and Cursor can quote GPUs, deploy
                pods, run commands, and tear them down safely within your
                prepaid budget.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  href="/mcp"
                  className={buttonVariants({ variant: "default", size: "sm" })}
                >
                  Explore Remote MCP
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                {docsLink.external ? (
                  <a
                    href={docsLink.href}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Read Documentation
                  </a>
                ) : (
                  <Link
                    href={docsLink.href}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Read Documentation
                  </Link>
                )}
                <a
                  href="/llms.txt"
                  className={buttonVariants({ variant: "ghost", size: "sm" })}
                >
                  View llms.txt
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <LandingQuickstartCard appUrl={BRAND.appUrl} />
          </Card>
        </section>

        {/* Frequently Asked Questions */}
        <LandingFaqSection />

        {/* Bottom CTA */}
        <section
          className="mt-24 text-center"
          aria-labelledby="bottom-cta-heading"
        >
          <Card className="p-8 sm:p-12 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-5">
            <h2
              id="bottom-cta-heading"
              className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
            >
              Ready to launch your next GPU pod?
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400 sm:text-base">
              Create a free account in seconds, browse Secure-tier
              inventory, and only pay for the exact seconds your workload runs.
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
                Explore GPUs
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
