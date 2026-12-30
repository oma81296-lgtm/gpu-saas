import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Scale,
  Sparkles,
} from "lucide-react";
import { BRAND, formatUsd } from "@/lib/brand";
import {
  COMPARISON_CATALOG,
  getComparisonBySlug,
} from "@/lib/comparisons";
import { getDocsHref } from "@/lib/domains";
import { getGpuBySlug, matchNodesForGpu } from "@/lib/gpu-catalog";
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

interface ComparePageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return COMPARISON_CATALOG.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({
  params,
}: ComparePageProps): Promise<Metadata> {
  const { slug } = await params;
  const comparison = getComparisonBySlug(slug);
  if (!comparison) {
    return {
      title: `Compare Cloud GPUs — ${BRAND.name}`,
    };
  }

  return buildPageMetadata({
    title: comparison.metaTitle,
    description: comparison.metaDescription,
    path: `/compare/${comparison.slug}`,
  });
}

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

export default async function CompareDetailPage({ params }: ComparePageProps) {
  const { slug } = await params;
  const comparison = getComparisonBySlug(slug);
  if (!comparison) {
    notFound();
  }

  const docsLink = getDocsHref("/");
  const liveNodes = await getLiveNodes();

  const recommendedGpus = comparison.recommendedGpuSlugs
    .map((gpuSlug) => {
      const gpu = getGpuBySlug(gpuSlug);
      if (!gpu) return null;
      const matched = matchNodesForGpu(liveNodes, gpu);
      const minPrice =
        matched.length > 0
          ? Math.min(...matched.map((n) => n.retailPricePerGpuHr))
          : undefined;
      const availableGpus = matched.reduce(
        (sum, n) => sum + n.availableGpuCount,
        0
      );
      return { gpu, minPrice, availableGpus };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  const otherComparisons = COMPARISON_CATALOG.filter(
    (c) => c.slug !== comparison.slug
  );

  const pageUrl = buildAbsoluteUrl(`/compare/${comparison.slug}`);

  const compareJsonLd = {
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
          {
            "@type": "ListItem",
            position: 3,
            name: `${BRAND.name} vs ${comparison.competitorName}`,
            item: pageUrl,
          },
        ],
      },
      {
        "@type": "WebPage",
        name: comparison.metaTitle,
        description: comparison.metaDescription,
        url: pageUrl,
      },
      {
        "@type": "FAQPage",
        mainEntity: comparison.faqs.map((item) => ({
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
      <JsonLd data={compareJsonLd} />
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
          <Link
            href="/compare"
            className="hover:text-zinc-200 transition-colors"
          >
            Compare
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-zinc-200 font-medium">
            {BRAND.name} vs {comparison.competitorName}
          </span>
        </nav>

        {/* Hero */}
        <section
          aria-labelledby="compare-detail-heading"
          className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 px-6 py-10 sm:px-10 sm:py-12 lg:px-14"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
          />

          <div className="relative max-w-3xl space-y-5">
            <Badge variant="emerald" className="text-xs">
              <Scale className="h-3.5 w-3.5" />
              {comparison.badge}
            </Badge>

            <h1
              id="compare-detail-heading"
              className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:leading-[1.1]"
            >
              {BRAND.name} vs {comparison.competitorName}
            </h1>

            <p className="text-base leading-relaxed text-zinc-300 sm:text-lg">
              {comparison.summary}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/browse"
                className={buttonVariants({ variant: "default", size: "lg" })}
              >
                Browse Live GPUs
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/pricing"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                View Prepaid Pricing
              </Link>
            </div>
          </div>
        </section>

        {/* Quick Verdict */}
        <section className="mt-10" aria-labelledby="verdict-heading">
          <Card className="p-6 border-emerald-500/30 bg-emerald-500/5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              <h2 id="verdict-heading">Quick Verdict</h2>
            </div>
            <p className="text-sm leading-relaxed text-zinc-200 sm:text-base">
              {comparison.verdict}
            </p>
          </Card>
        </section>

        {/* Side-by-Side Comparison Matrix */}
        <section className="mt-14" aria-labelledby="matrix-heading">
          <div className="mb-5 space-y-1">
            <h2
              id="matrix-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Feature-by-Feature Comparison
            </h2>
            <p className="text-sm text-zinc-400">
              How {BRAND.name} and {comparison.competitorName} differ on
              billing, hardware, automation, and developer experience.
            </p>
          </div>

          <Card className="overflow-hidden border-zinc-800/90">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800/80 bg-zinc-900/50 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <th className="px-5 py-3.5 w-1/4">Category</th>
                    <th className="px-5 py-3.5 w-[37.5%] text-emerald-400">
                      {BRAND.name}
                    </th>
                    <th className="px-5 py-3.5 w-[37.5%] text-zinc-300">
                      {comparison.competitorName}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 text-sm">
                  {comparison.rows.map((row) => (
                    <tr
                      key={row.feature}
                      className="transition-colors hover:bg-zinc-900/40"
                    >
                      <th
                        scope="row"
                        className="px-5 py-4 font-semibold text-white align-top"
                      >
                        {row.feature}
                      </th>
                      <td className="px-5 py-4 text-zinc-200 align-top">
                        {row.voltgpu}
                      </td>
                      <td className="px-5 py-4 text-zinc-400 align-top">
                        {row.competitor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        {/* When to Choose Each */}
        <section
          className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-2"
          aria-labelledby="when-to-choose-heading"
        >
          <h2 id="when-to-choose-heading" className="sr-only">
            Which platform fits your workload
          </h2>
          <Card className="p-6 border-emerald-500/30 bg-zinc-900/40 space-y-4">
            <h3 className="text-lg font-semibold text-white">
              When to choose {BRAND.name}
            </h3>
            <ul className="space-y-3">
              {comparison.whenToChooseVoltGpu.map((point) => (
                <li
                  key={point}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-6 border-zinc-800/90 bg-zinc-900/30 space-y-4">
            <h3 className="text-lg font-semibold text-white">
              When {comparison.competitorName} may be a better fit
            </h3>
            <ul className="space-y-3">
              {comparison.whenToChooseCompetitor.map((point) => (
                <li
                  key={point}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-400"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </Card>
        </section>

        {/* Deep-Dive Highlights */}
        <section className="mt-14" aria-labelledby="highlights-heading">
          <h2
            id="highlights-heading"
            className="text-xl font-bold tracking-tight text-white sm:text-2xl mb-6"
          >
            Why teams switch to {BRAND.name}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {comparison.highlights.map((item) => (
              <Card
                key={item.title}
                className="p-5 border-zinc-800/90 space-y-2"
              >
                <h3 className="text-base font-semibold text-white">
                  {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-zinc-400">
                  {item.detail}
                </p>
              </Card>
            ))}
          </div>
        </section>

        {/* Live VoltGPU Rates for Relevant GPUs */}
        {recommendedGpus.length > 0 && (
          <section className="mt-16" aria-labelledby="live-rates-heading">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <div>
                <h2
                  id="live-rates-heading"
                  className="text-xl font-bold tracking-tight text-white sm:text-2xl"
                >
                  Popular GPUs on {BRAND.name}
                </h2>
                <p className="text-sm text-zinc-400">
                  Inspect live per-second hourly rates and specs.
                </p>
              </div>
              <Link
                href="/gpus"
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                View all 14 GPUs
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {recommendedGpus.map(({ gpu, minPrice, availableGpus }) => (
                <Link
                  key={gpu.slug}
                  href={`/gpus/${gpu.slug}`}
                  className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
                >
                  <Card className="h-full p-4 border-zinc-800/90 transition-all group-hover:border-emerald-500/50 group-hover:bg-zinc-900/90 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-semibold text-sm text-white group-hover:text-emerald-300 transition-colors">
                          <Cpu className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          <span>{gpu.shortName}</span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-400">
                          {gpu.memoryType}
                        </p>
                      </div>
                      {minPrice !== undefined && (
                        <div className="text-right shrink-0">
                          <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                            {formatUsd(minPrice)}
                          </div>
                          <div className="text-[10px] text-zinc-500">/hr</div>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs text-zinc-400 border-t border-zinc-800/70 pt-2.5">
                      <span>
                        {availableGpus > 0
                          ? `${availableGpus} live now`
                          : gpu.architecture}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                        Details
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Comparison FAQ */}
        <section className="mt-16" aria-labelledby="compare-faq-heading">
          <h2
            id="compare-faq-heading"
            className="text-xl font-bold tracking-tight text-white sm:text-2xl mb-6"
          >
            {BRAND.name} vs {comparison.competitorName} FAQ
          </h2>

          <div className="grid grid-cols-1 gap-3">
            {comparison.faqs.map((item, idx) => (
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

        {/* Cross-links to Other Comparisons */}
        <section className="mt-16" aria-labelledby="other-comparisons-heading">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <h2
              id="other-comparisons-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              More GPU Cloud Comparisons
            </h2>
            <Link
              href="/compare"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
            >
              All comparisons
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {otherComparisons.map((other) => (
              <Link
                key={other.slug}
                href={`/compare/${other.slug}`}
                className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
              >
                <Card className="h-full p-4 border-zinc-800/90 transition-all group-hover:border-emerald-500/50 group-hover:bg-zinc-900/90 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="text-xs text-zinc-500">{other.badge}</div>
                    <div className="mt-0.5 font-semibold text-sm text-white group-hover:text-emerald-300 transition-colors">
                      {BRAND.name} {other.shortLabel}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                    Compare
                    <ArrowRight className="h-3 w-3" />
                  </span>
                </Card>
              </Link>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mt-20 text-center">
          <Card className="p-8 sm:p-10 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight text-white">
              Ready to try {BRAND.name}?
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400">
              Create a free account in seconds, deploy a Secure-tier GPU pod
              with one-click templates or Remote MCP, and pay only for exact
              seconds used.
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
                href="/mcp"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Explore Remote MCP
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
