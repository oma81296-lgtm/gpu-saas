import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getSafeErrorMessage } from "@/lib/api-error";
import { BRAND } from "@/lib/brand";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import {
  getCuratedTemplates,
  getPublicMarketplaceNodes,
} from "@/lib/marketplace";
import { toPublicCuratedTemplate } from "@/lib/public-docs";
import { JsonLd } from "@/components/json-ld";
import { buildAbsoluteUrl, buildPageMetadata } from "@/lib/seo";
import { DeployAppClient } from "./deploy-app-client";

export const dynamic = "force-dynamic";

interface DeployAppPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: DeployAppPageProps): Promise<Metadata> {
  const { slug } = await params;
  const templates = await getCuratedTemplates().catch(() => []);
  const app = templates.find(
    (t) => t.category === "ai_app" && t.slug === slug
  );

  if (!app) {
    return {
      title: `Deploy App — ${BRAND.name}`,
    };
  }

  const title = `Deploy ${app.name} on Cloud GPU — One-Click Setup | ${BRAND.name}`;
  return buildPageMetadata({
    title,
    description: app.description,
    path: `/apps/${app.slug}`,
  });
}

export default async function DeployAppPage({ params }: DeployAppPageProps) {
  const { slug } = await params;

  const [tplResult, gpuResult] = await Promise.allSettled([
    getCuratedTemplates(),
    getPublicMarketplaceNodes(false),
  ]);

  const templates =
    tplResult.status === "fulfilled" ? tplResult.value : [];
  const matched = templates.find(
    (t) => t.category === "ai_app" && t.slug === slug
  );

  if (!matched) {
    notFound();
  }

  let initialNodes: PublicMarketplaceGpuNode[] = [];
  let initialGeneratedAt: string | null = null;
  let initialGpuError: string | null = null;

  if (gpuResult.status === "fulfilled") {
    initialNodes = gpuResult.value.nodes;
    initialGeneratedAt = gpuResult.value.generatedAt;
  } else {
    initialGpuError = getSafeErrorMessage(
      gpuResult.reason,
      "Unable to load live GPU inventory. Please refresh and try again."
    );
  }

  const publicApp = toPublicCuratedTemplate(matched);
  const lowestHourlyRate =
    initialNodes.length > 0
      ? Math.min(...initialNodes.map((n) => n.retailPricePerGpuHr))
      : undefined;

  const appJsonLd = {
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
            name: "AI Apps",
            item: buildAbsoluteUrl("/apps"),
          },
          {
            "@type": "ListItem",
            position: 3,
            name: publicApp.name,
            item: buildAbsoluteUrl(`/apps/${publicApp.slug}`),
          },
        ],
      },
      {
        "@type": "SoftwareApplication",
        name: `${publicApp.name} on ${BRAND.name}`,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Linux",
        description: publicApp.description,
        url: buildAbsoluteUrl(`/apps/${publicApp.slug}`),
        ...(lowestHourlyRate !== undefined
          ? {
              offers: {
                "@type": "Offer",
                priceCurrency: "USD",
                price: lowestHourlyRate.toFixed(2),
                availability: "https://schema.org/InStock",
              },
            }
          : {}),
      },
    ],
  };

  return (
    <>
      <JsonLd data={appJsonLd} />
      <DeployAppClient
        app={publicApp}
        initialNodes={initialNodes}
        initialGeneratedAt={initialGeneratedAt}
        initialGpuError={initialGpuError}
      />
    </>
  );
}
