import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bot, Scale, ShieldCheck, Zap } from "lucide-react";
import { BRAND } from "@/lib/brand";
import { COMPARISON_CATALOG } from "@/lib/comparisons";
import { getDocsHref } from "@/lib/domains";
import { buildAbsoluteUrl, buildPageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { LandingHeader } from "@/components/landing-header";
import { LandingAccountCta } from "@/components/landing-interactive";
import { SiteFooter } from "@/components/site-footer";
import { buttonVariants } from "@/components/ui/button-variants";
import { Badge, Card } from "@/components/ui/primitives";

export const revalidate = 3600;

export const metadata: Metadata = buildPageMetadata({
  title: `Compare ${BRAND.name} vs RunPod, Vast.ai, Lambda Labs, Modal & AWS`,
  description: `Side-by-side cloud GPU comparisons: see how ${BRAND.name}'s per-second prepaid billing, $0 auto-stop protection, dedicated Secure-tier NVIDIA GPUs, and native Remote MCP server compare against RunPod, Vast.ai, Lambda Labs, Modal, and AWS EC2.`,
  path: "/compare",
});

export default function CompareHubPage() {
  const docsLink = getDocsHref("/");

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
            name: "Compare",
            item: buildAbsoluteUrl("/compare"),
          },
        ],
      },
      {
        "@type": "ItemList",
        name: `${BRAND.name} Cloud GPU Comparisons`,
        numberOfItems: COMPARISON_CATALOG.length,
        itemListElement: COMPARISON_CATALOG.map((item, idx) => ({
          "@type": "ListItem",
          position: idx + 1,
          name: `${BRAND.name} vs ${item.competitorName}`,
          url: buildAbsoluteUrl(`/compare/${item.slug}`),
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
          aria-labelledby="compare-hub-heading"
          className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 px-6 py-12 sm:px-10 sm:py-14 lg:px-14"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
          />
          <div className="relative max-w-3xl space-y-5">
            <Badge variant="emerald" className="text-xs">
              <Scale className="h-3.5 w-3.5" />
              Cloud GPU Comparisons
            </Badge>
            <h1
              id="compare-hub-heading"
              className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:leading-[1.1]"
            >
              How {BRAND.name} Compares to Other GPU Clouds
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              Honest, side-by-side breakdowns comparing {BRAND.name} against
              RunPod, Vast.ai, Lambda Labs, Modal, and AWS EC2 across billing
              granularity, prepaid safety, hardware reliability, one-click AI
              apps, and Remote MCP automation.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/browse"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                Browse Live GPUs
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/gpus"
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                Explore All 14 GPU Models
              </Link>
            </div>
          </div>
        </section>

        {/* Core Differentiators */}
        <section className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="p-5 flex items-start gap-3.5 border-zinc-800/90">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Per-Second Prepaid Metering
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Top up from $5 and pay only for exact seconds used—no
                subscriptions or hourly rounding.
              </p>
            </div>
          </Card>
          <Card className="p-5 flex items-start gap-3.5 border-zinc-800/90">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Hard $0 Auto-Stop Protection
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Pods stop automatically when your wallet hits $0 so forgotten
                experiments never become surprise bills.
              </p>
            </div>
          </Card>
          <Card className="p-5 flex items-start gap-3.5 border-zinc-800/90">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Native Remote MCP Server
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Let Claude, Cursor, and Claude Code quote GPUs, deploy pods, run
                commands, and shut down idle hardware.
              </p>
            </div>
          </Card>
        </section>

        {/* Comparison Cards */}
        <section className="mt-14" aria-labelledby="compare-list-heading">
          <div className="mb-6 space-y-1.5">
            <h2
              id="compare-list-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Side-by-Side Guides
            </h2>
            <p className="text-sm text-zinc-400">
              Select a provider to inspect feature matrices, tradeoffs, and
              workload fit.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {COMPARISON_CATALOG.map((item) => (
              <Link
                key={item.slug}
                href={`/compare/${item.slug}`}
                className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
              >
                <Card className="h-full p-6 flex flex-col justify-between gap-5 border-zinc-800/90 transition-all group-hover:border-emerald-500/50 group-hover:bg-zinc-900/90">
                  <div className="space-y-3">
                    <Badge variant="cyan" className="text-[11px]">
                      {item.badge}
                    </Badge>
                    <h3 className="text-lg font-semibold text-white group-hover:text-emerald-300 transition-colors">
                      {BRAND.name} vs {item.competitorName}
                    </h3>
                    <p className="text-sm leading-relaxed text-zinc-400">
                      {item.tagline}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-zinc-800/70 pt-3.5 text-xs">
                    <span className="text-zinc-500">
                      {item.rows.length} comparison points
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-400 group-hover:text-emerald-300">
                      Read comparison
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mt-20 text-center">
          <Card className="p-8 sm:p-10 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Try {BRAND.name} with zero commitment
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400">
              Create a free account in seconds, browse live Secure-tier NVIDIA
              GPUs, and only pay for exact active seconds.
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
                href="/pricing"
                className={buttonVariants({ variant: "outline", size: "default" })}
              >
                View Transparent Pricing
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
