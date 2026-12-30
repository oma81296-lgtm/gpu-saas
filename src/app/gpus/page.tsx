import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Cpu, Layers, ShieldCheck, Zap } from "lucide-react";
import { BRAND, formatUsd } from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import {
  GPU_CATALOG,
  matchNodesForGpu,
  type GpuCategory,
} from "@/lib/gpu-catalog";
import { fetchPublicNodes } from "@/lib/lium/client";
import { buildMarketplaceNodes, getActivePricingRules } from "@/lib/pricing";
import { buildAbsoluteUrl, buildPageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { LandingHeader } from "@/components/landing-header";
import { LandingAccountCta } from "@/components/landing-interactive";
import { SiteFooter } from "@/components/site-footer";
import { buttonVariants } from "@/components/ui/button-variants";
import { Badge, Card } from "@/components/ui/primitives";

export const revalidate = 60;

export const metadata: Metadata = buildPageMetadata({
  title: `Cloud GPUs — Rent NVIDIA H100, H200, B200, B300 & RTX GPUs | ${BRAND.name}`,
  description: `Compare specs, VRAM, and live per-second hourly rates across 14 dedicated NVIDIA cloud GPUs on ${BRAND.name} — from RTX 3090/4090/5090 and RTX PRO 6000 Blackwell to H100, H200, B200, B300, L40S, and DGX Spark.`,
  path: "/gpus",
});

const CATEGORY_SECTIONS: readonly {
  key: GpuCategory;
  title: string;
  subtitle: string;
}[] = [
  {
    key: "datacenter",
    title: "Datacenter GPUs",
    subtitle:
      "High-bandwidth HBM and ECC datacenter accelerators for LLM training, production serving, and multimodal AI.",
  },
  {
    key: "blackwell-pro",
    title: "RTX PRO 6000 Blackwell",
    subtitle:
      "96 GB ECC GDDR7 Blackwell editions for single-GPU 70B LLM serving, rendering, and enterprise workloads.",
  },
  {
    key: "rtx",
    title: "RTX Series",
    subtitle:
      "High-value 24 GB–32 GB GPUs for ComfyUI, Flux LoRA training, video generation, and fast quantized inference.",
  },
  {
    key: "ai-system",
    title: "Grace Blackwell AI Systems",
    subtitle:
      "Unified-memory NVIDIA AI supercomputers for prototyping 70B–200B FP4 models without discrete VRAM limits.",
  },
];

async function getLiveNodes() {
  try {
    const [feed, rules] = await Promise.all([
      fetchPublicNodes(),
      getActivePricingRules(),
    ]);
    return buildMarketplaceNodes(feed.nodes || [], rules);
  } catch {
    return [];
  }
}

export default async function GpusHubPage() {
  const docsLink = getDocsHref("/");
  const liveNodes = await getLiveNodes();

  const gpuStats = new Map(
    GPU_CATALOG.map((gpu) => {
      const matched = matchNodesForGpu(liveNodes, gpu);
      const minPrice =
        matched.length > 0
          ? Math.min(...matched.map((n) => n.retailPricePerGpuHr))
          : undefined;
      const availableGpus = matched.reduce(
        (sum, n) => sum + n.availableGpuCount,
        0
      );
      return [gpu.slug, { minPrice, availableGpus }] as const;
    })
  );

  const hubJsonLd = {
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
            name: "Cloud GPUs",
            item: buildAbsoluteUrl("/gpus"),
          },
        ],
      },
      {
        "@type": "ItemList",
        name: `${BRAND.name} Cloud GPU Catalog`,
        numberOfItems: GPU_CATALOG.length,
        itemListElement: GPU_CATALOG.map((gpu, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: gpu.name,
          url: buildAbsoluteUrl(`/gpus/${gpu.slug}`),
        })),
      },
    ],
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <JsonLd data={hubJsonLd} />
      <LandingHeader docsHref={docsLink.href} docsExternal={docsLink.external} />

      <main className="mx-auto max-w-7xl px-4 pt-12 pb-20 sm:px-6 lg:px-8 lg:pt-16 lg:pb-24">
        {/* Hero */}
        <section
          aria-labelledby="gpus-hub-heading"
          className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 px-6 py-12 sm:px-10 sm:py-14 lg:px-14"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
          />
          <div className="relative max-w-3xl space-y-5">
            <Badge variant="emerald" className="text-xs">
              <Cpu className="h-3.5 w-3.5" />
              14 Dedicated NVIDIA GPU Models · Per-Second Prepaid Billing
            </Badge>
            <h1
              id="gpus-hub-heading"
              className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:leading-[1.1]"
            >
              On-Demand NVIDIA Cloud GPUs
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              Compare VRAM, architecture, and live hourly pricing across every
              GPU on {BRAND.name}. Launch dedicated Secure-tier pods with root
              SSH, one-click AI apps, Remote MCP automation, and automatic $0
              stop protection.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/browse"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                Browse Live Inventory
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/pricing"
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                Compare All Pricing
              </Link>
            </div>
          </div>
        </section>

        {/* Value Highlights */}
        <section className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="p-5 flex items-start gap-3.5 border-zinc-800/90">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Metered Per Second
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Pay only for exact seconds active. Stop your pod anytime with
                zero hourly rounding or subscriptions.
              </p>
            </div>
          </Card>
          <Card className="p-5 flex items-start gap-3.5 border-zinc-800/90">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Strict Prepaid Safety
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Automatic pod termination at $0 balance prevents surprise cloud
                invoices and runaway experiments.
              </p>
            </div>
          </Card>
          <Card className="p-5 flex items-start gap-3.5 border-zinc-800/90">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                One-Click Apps &amp; MCP
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Launch PyTorch, vLLM, ComfyUI, or Ollama—or automate GPU pods
                directly from Claude &amp; Cursor.
              </p>
            </div>
          </Card>
        </section>

        {/* Categorized GPU Grid */}
        {CATEGORY_SECTIONS.map((section) => {
          const items = GPU_CATALOG.filter((g) => g.category === section.key);
          if (items.length === 0) return null;

          return (
            <section
              key={section.key}
              className="mt-16"
              aria-labelledby={`cat-${section.key}`}
            >
              <div className="mb-6 space-y-1.5">
                <h2
                  id={`cat-${section.key}`}
                  className="text-xl font-bold tracking-tight text-white sm:text-2xl"
                >
                  {section.title}
                </h2>
                <p className="text-sm text-zinc-400">{section.subtitle}</p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {items.map((gpu) => {
                  const stats = gpuStats.get(gpu.slug);
                  const isLive =
                    stats !== undefined && stats.availableGpus > 0;

                  return (
                    <Link
                      key={gpu.slug}
                      href={`/gpus/${gpu.slug}`}
                      className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                    >
                      <Card className="h-full p-5 flex flex-col justify-between gap-4 border-zinc-800/90 transition-all group-hover:border-emerald-500/50 group-hover:bg-zinc-900/90">
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h3 className="text-base font-semibold text-white group-hover:text-emerald-300 transition-colors">
                                {gpu.shortName}
                              </h3>
                              <p className="text-xs text-zinc-400">
                                {gpu.memoryType} · {gpu.architecture}
                              </p>
                            </div>
                            {isLive && stats.minPrice !== undefined ? (
                              <div className="text-right shrink-0">
                                <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                                  {formatUsd(stats.minPrice)}
                                </div>
                                <div className="text-[11px] text-zinc-500">
                                  / GPU hr
                                </div>
                              </div>
                            ) : (
                              <Badge variant="default" className="text-[11px]">
                                On-demand
                              </Badge>
                            )}
                          </div>

                          <p className="text-xs leading-relaxed text-zinc-400 line-clamp-2">
                            {gpu.tagline}
                          </p>
                        </div>

                        <div className="flex items-center justify-between border-t border-zinc-800/70 pt-3 text-xs">
                          <span className="text-zinc-400">
                            {isLive
                              ? `${stats.availableGpus} ${
                                  stats.availableGpus === 1 ? "GPU" : "GPUs"
                                } live now`
                              : gpu.memoryBandwidth}
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-400 group-hover:text-emerald-300">
                            Specs &amp; pricing
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}

        {/* Bottom CTA */}
        <section className="mt-20 text-center">
          <Card className="p-8 sm:p-10 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Need help picking the right GPU?
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400">
              Explore live availability and filter by VRAM, multi-GPU count, and
              hourly price in the marketplace—or create a free account in
              seconds.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <LandingAccountCta
                variant="default"
                size="default"
                signedOutLabel="Create Free Account"
                signedInLabel="Go to Console"
                showArrow
              />
              <Link
                href="/browse"
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                Open Live Marketplace
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
