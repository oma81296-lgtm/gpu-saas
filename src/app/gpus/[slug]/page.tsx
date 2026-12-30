import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  Cpu,
  HardDrive,
  Lock,
  Rocket,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import { BRAND, formatUsd } from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import {
  GPU_CATALOG,
  buildGpuFaqs,
  getGpuBySlug,
  matchNodesForGpu,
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

interface GpuPageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return GPU_CATALOG.map((gpu) => ({ slug: gpu.slug }));
}

async function getLiveGpuMetrics(slug: string) {
  const gpu = getGpuBySlug(slug);
  if (!gpu) return null;

  try {
    const [feed, rules] = await Promise.all([
      fetchPublicNodes(),
      getActivePricingRules(),
    ]);
    const nodes = buildMarketplaceNodes(feed.nodes || [], rules);
    const matched = matchNodesForGpu(nodes, gpu);

    if (matched.length === 0) {
      return {
        matchedCount: 0,
        availableGpus: 0,
        minPricePerGpuHr: undefined as number | undefined,
        maxPricePerGpuHr: undefined as number | undefined,
        gpuCounts: [] as number[],
      };
    }

    const minPricePerGpuHr = Math.min(
      ...matched.map((n) => n.retailPricePerGpuHr)
    );
    const maxPricePerGpuHr = Math.max(
      ...matched.map((n) => n.retailPricePerGpuHr)
    );
    const availableGpus = matched.reduce(
      (sum, n) => sum + n.availableGpuCount,
      0
    );
    const gpuCounts = Array.from(
      new Set(matched.map((n) => n.gpuCount))
    ).sort((a, b) => a - b);

    return {
      matchedCount: matched.length,
      availableGpus,
      minPricePerGpuHr,
      maxPricePerGpuHr,
      gpuCounts,
    };
  } catch {
    return {
      matchedCount: 0,
      availableGpus: 0,
      minPricePerGpuHr: undefined as number | undefined,
      maxPricePerGpuHr: undefined as number | undefined,
      gpuCounts: [] as number[],
    };
  }
}

export async function generateMetadata({
  params,
}: GpuPageProps): Promise<Metadata> {
  const { slug } = await params;
  const gpu = getGpuBySlug(slug);
  if (!gpu) {
    return {
      title: `Cloud GPU — ${BRAND.name}`,
    };
  }

  const metrics = await getLiveGpuMetrics(slug);
  const priceSuffix =
    metrics?.minPricePerGpuHr !== undefined
      ? ` — From ${formatUsd(metrics.minPricePerGpuHr)}/hr`
      : " — Per-Second Pricing";

  return buildPageMetadata({
    title: `Rent ${gpu.name} Cloud GPU${priceSuffix} | ${BRAND.name}`,
    description: gpu.metaDescription,
    path: `/gpus/${gpu.slug}`,
  });
}

export default async function GpuDetailPage({ params }: GpuPageProps) {
  const { slug } = await params;
  const gpu = getGpuBySlug(slug);
  if (!gpu) {
    notFound();
  }

  const docsLink = getDocsHref("/");
  const metrics = await getLiveGpuMetrics(gpu.slug);
  const faqs = buildGpuFaqs(gpu, metrics?.minPricePerGpuHr);
  const relatedGpus = gpu.relatedSlugs
    .map((s) => getGpuBySlug(s))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  const browseHref = `/browse?gpu=${encodeURIComponent(gpu.browseQuery)}`;
  const hasLiveStock =
    metrics !== null &&
    metrics.availableGpus > 0 &&
    metrics.minPricePerGpuHr !== undefined;
  const perSecondCents =
    hasLiveStock && metrics.minPricePerGpuHr !== undefined
      ? (metrics.minPricePerGpuHr / 3600).toFixed(5)
      : null;

  const gpuJsonLd = {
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
          {
            "@type": "ListItem",
            position: 3,
            name: gpu.name,
            item: buildAbsoluteUrl(`/gpus/${gpu.slug}`),
          },
        ],
      },
      {
        "@type": "Product",
        name: `${gpu.name} Cloud GPU on ${BRAND.name}`,
        description: gpu.description,
        brand: {
          "@type": "Brand",
          name: "NVIDIA",
        },
        category: "Cloud GPU Compute",
        url: buildAbsoluteUrl(`/gpus/${gpu.slug}`),
        ...(hasLiveStock &&
        metrics.minPricePerGpuHr !== undefined &&
        metrics.maxPricePerGpuHr !== undefined
          ? {
              offers: {
                "@type": "AggregateOffer",
                priceCurrency: "USD",
                lowPrice: metrics.minPricePerGpuHr.toFixed(2),
                highPrice: metrics.maxPricePerGpuHr.toFixed(2),
                offerCount: metrics.matchedCount,
                availability: "https://schema.org/InStock",
              },
            }
          : {}),
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((item) => ({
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
      <JsonLd data={gpuJsonLd} />
      <LandingHeader docsHref={docsLink.href} docsExternal={docsLink.external} />

      <main className="mx-auto max-w-7xl px-4 pt-10 pb-20 sm:px-6 lg:px-8 lg:pt-14 lg:pb-24">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-6 flex flex-wrap items-center gap-2 text-xs text-zinc-400"
        >
          <Link href="/" className="hover:text-zinc-200 transition-colors">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <Link href="/gpus" className="hover:text-zinc-200 transition-colors">
            Cloud GPUs
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-zinc-200 font-medium">{gpu.shortName}</span>
        </nav>

        {/* Hero + Live Pricing Card */}
        <section
          aria-labelledby="gpu-detail-heading"
          className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 px-6 py-10 sm:px-10 sm:py-12 lg:px-12"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
          />

          <div className="relative grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
            <div className="space-y-5 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="emerald" className="text-xs">
                  <Cpu className="h-3.5 w-3.5" />
                  {gpu.categoryLabel}
                </Badge>
                <Badge variant="cyan" className="text-xs">
                  {gpu.memoryType}
                </Badge>
                {gpu.highTierApproval && (
                  <Badge variant="amber" className="text-xs">
                    High-Tier Access Approval
                  </Badge>
                )}
              </div>

              <h1
                id="gpu-detail-heading"
                className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:leading-[1.1]"
              >
                Rent {gpu.name} Cloud GPUs
              </h1>

              <p className="text-base leading-relaxed text-zinc-300 sm:text-lg">
                {gpu.description}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={browseHref}
                  className={buttonVariants({ variant: "default", size: "lg" })}
                >
                  Deploy {gpu.shortName}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/pricing"
                  className={buttonVariants({ variant: "outline", size: "lg" })}
                >
                  All GPU Pricing
                </Link>
              </div>
            </div>

            {/* Live Pricing & Availability Panel */}
            <div className="lg:col-span-5">
              <Card className="p-6 border-zinc-800 bg-zinc-900/60 space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Live Marketplace Status
                  </span>
                  {hasLiveStock ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      {metrics.availableGpus}{" "}
                      {metrics.availableGpus === 1 ? "GPU" : "GPUs"} available
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                      <span className="h-2 w-2 rounded-full bg-zinc-500" />
                      Dynamic capacity
                    </span>
                  )}
                </div>

                {hasLiveStock && metrics.minPricePerGpuHr !== undefined ? (
                  <div className="space-y-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-3xl font-bold text-emerald-400 tabular-nums">
                        {formatUsd(metrics.minPricePerGpuHr)}
                      </span>
                      <span className="text-sm text-zinc-400">
                        / GPU / hour starting
                      </span>
                    </div>
                    {perSecondCents && (
                      <p className="text-xs text-zinc-400 font-mono">
                        ≈ ${perSecondCents} per second · billed per second
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="text-lg font-semibold text-white">
                      Per-Second Prepaid Billing
                    </div>
                    <p className="text-xs leading-relaxed text-zinc-400">
                      Live {gpu.shortName} nodes update continuously as
                      Secure-tier capacity opens. Check the live marketplace for
                      current rates and instant deployment.
                    </p>
                  </div>
                )}

                <dl className="grid grid-cols-2 gap-3 border-t border-zinc-800/80 pt-4 text-xs">
                  <div>
                    <dt className="text-zinc-500">VRAM / Memory</dt>
                    <dd className="mt-0.5 font-medium text-zinc-100">
                      {gpu.memoryType}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Bandwidth</dt>
                    <dd className="mt-0.5 font-medium text-zinc-100">
                      {gpu.memoryBandwidth}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Architecture</dt>
                    <dd className="mt-0.5 font-medium text-zinc-100">
                      {gpu.architecture}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">
                      {hasLiveStock && metrics.gpuCounts.length > 0
                        ? "Live Configs"
                        : "Interconnect"}
                    </dt>
                    <dd className="mt-0.5 font-medium text-zinc-100">
                      {hasLiveStock && metrics.gpuCounts.length > 0
                        ? metrics.gpuCounts.map((c) => `${c}x`).join(", ")
                        : gpu.interconnect}
                    </dd>
                  </div>
                </dl>

                <Link
                  href={browseHref}
                  className={`${buttonVariants({
                    variant: "default",
                    size: "sm",
                  })} w-full justify-center`}
                >
                  Inspect Live {gpu.shortName} Nodes
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Card>
            </div>
          </div>
        </section>

        {/* Hardware Specs + Ideal Use Cases */}
        <section
          className="mt-16 grid grid-cols-1 gap-8 lg:grid-cols-12"
          aria-labelledby="specs-heading"
        >
          <div className="lg:col-span-5 space-y-4">
            <h2
              id="specs-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              {gpu.shortName} Specifications
            </h2>
            <Card className="divide-y divide-zinc-800/80 border-zinc-800/90">
              {[
                { label: "GPU Model", value: gpu.name },
                { label: "Architecture", value: gpu.architecture },
                { label: "Memory", value: gpu.memoryType },
                { label: "Memory Bandwidth", value: gpu.memoryBandwidth },
                { label: "Interconnect", value: gpu.interconnect },
                { label: "Typical Power (TDP)", value: gpu.tdp },
                {
                  label: "Billing",
                  value: "Per-second prepaid · $0 auto-stop",
                },
              ].map((spec) => (
                <div
                  key={spec.label}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm"
                >
                  <span className="text-zinc-400">{spec.label}</span>
                  <span className="text-right font-medium text-zinc-100">
                    {spec.value}
                  </span>
                </div>
              ))}
            </Card>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Top Workloads for {gpu.shortName}
            </h2>
            <div className="grid grid-cols-1 gap-4">
              {gpu.workloads.map((workload) => (
                <Card
                  key={workload.title}
                  className="p-5 border-zinc-800/90 space-y-1.5"
                >
                  <h3 className="text-base font-semibold text-white">
                    {workload.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-zinc-400">
                    {workload.detail}
                  </p>
                </Card>
              ))}
            </div>

            <Card className="p-5 border-zinc-800/90 bg-zinc-900/40">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">
                Best For
              </h3>
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {gpu.bestFor.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-sm text-zinc-200"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </section>

        {/* Platform Advantages */}
        <section
          className="mt-16"
          aria-labelledby="platform-advantages-heading"
        >
          <div className="max-w-2xl space-y-2 mb-6">
            <h2
              id="platform-advantages-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Why run {gpu.shortName} on {BRAND.name}
            </h2>
            <p className="text-sm text-zinc-400">
              Dedicated Secure-tier hardware paired with strict prepaid controls
              and developer-first tooling.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Zap,
                accent: "bg-emerald-500/15 text-emerald-400",
                title: "True Per-Second Metering",
                body: "Only pay for exact active seconds. Spin up a pod for a 12-minute training run or benchmark and stop immediately.",
              },
              {
                icon: ShieldCheck,
                accent: "bg-cyan-500/15 text-cyan-400",
                title: "Zero Surprise Bills",
                body: "Prepaid wallet credits with low-balance alerts and automatic stop at $0 balance—no runaway postpaid invoices.",
              },
              {
                icon: Rocket,
                accent: "bg-violet-500/15 text-violet-400",
                title: "One-Click AI Apps",
                body: "Deploy ComfyUI, vLLM, Ollama, PyTorch, JupyterLab, and Ostris AI Toolkit with instant HTTPS access.",
              },
              {
                icon: Bot,
                accent: "bg-amber-500/15 text-amber-300",
                title: "Native Remote MCP Server",
                body: "Connect Claude, Cursor, or Claude Code to quote GPUs, deploy pods, run commands, and shut down idle instances.",
              },
              {
                icon: HardDrive,
                accent: "bg-emerald-500/15 text-emerald-400",
                title: "Persistent Volumes & Backups",
                body: "Keep model weights, LoRA checkpoints, and datasets safely stored across pod sessions.",
              },
              {
                icon: Terminal,
                accent: "bg-cyan-500/15 text-cyan-400",
                title: "Full Root SSH & Ports",
                body: "Every pod includes dedicated root SSH access, exposed HTTP ports, and real-time GPU telemetry.",
              },
            ].map((feature) => {
              const Icon = feature.icon;
              return (
                <Card
                  key={feature.title}
                  className="p-5 border-zinc-800/90 space-y-2.5"
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${feature.accent}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="text-sm font-semibold text-white">
                    {feature.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-zinc-400">
                    {feature.body}
                  </p>
                </Card>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 text-xs">
            <Link
              href="/apps"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Explore One-Click AI Apps
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/mcp"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Connect Remote MCP Server
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>

        {/* GPU-Specific FAQ */}
        <section className="mt-16" aria-labelledby="gpu-faq-heading">
          <div className="max-w-2xl space-y-2 mb-6">
            <h2
              id="gpu-faq-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              {gpu.shortName} Cloud GPU FAQ
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {faqs.map((item, idx) => (
              <details
                key={item.question}
                open={idx === 0}
                className="group rounded-xl border border-zinc-800/90 bg-zinc-900/40 transition-colors open:border-zinc-700/90"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-semibold text-white sm:text-base">
                  <span>{item.question}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 group-open:rotate-180 group-open:text-emerald-400" />
                </summary>
                <div className="border-t border-zinc-800/70 px-5 py-4 text-sm leading-relaxed text-zinc-400">
                  {item.answer}
                </div>
              </details>
            ))}
          </div>
        </section>

        {/* Related GPUs Internal Linking */}
        {relatedGpus.length > 0 && (
          <section className="mt-16" aria-labelledby="related-gpus-heading">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
              <h2
                id="related-gpus-heading"
                className="text-xl font-bold tracking-tight text-white sm:text-2xl"
              >
                Compare Related NVIDIA GPUs
              </h2>
              <Link
                href="/gpus"
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                View all 14 GPUs
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {relatedGpus.map((rel) => (
                <Link
                  key={rel.slug}
                  href={`/gpus/${rel.slug}`}
                  className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                >
                  <Card className="h-full p-4 border-zinc-800/90 transition-all group-hover:border-emerald-500/50 group-hover:bg-zinc-900/90 flex flex-col justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm text-white group-hover:text-emerald-300 transition-colors">
                        {rel.shortName}
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        {rel.memoryType} · {rel.architecture}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                      Compare specs
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Bottom CTA */}
        <section className="mt-20 text-center">
          <Card className="p-8 sm:p-10 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-4">
            <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Lock className="h-3 w-3" />
              Dedicated Secure-Tier Compute
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ready to launch your {gpu.shortName} pod?
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400">
              Create a free account in seconds, top up prepaid credits, and only
              pay for the exact seconds your {gpu.shortName} runs.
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
                href={browseHref}
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Browse {gpu.shortName} Nodes
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
