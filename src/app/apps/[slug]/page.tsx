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

  const title = `Deploy ${app.name} — ${BRAND.name}`;
  return {
    title,
    description: app.description,
    alternates: {
      canonical: `/apps/${app.slug}`,
    },
    openGraph: {
      type: "website",
      url: `/apps/${app.slug}`,
      siteName: BRAND.name,
      title,
      description: app.description,
    },
  };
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

  return (
    <DeployAppClient
      app={toPublicCuratedTemplate(matched)}
      initialNodes={initialNodes}
      initialGeneratedAt={initialGeneratedAt}
      initialGpuError={initialGpuError}
    />
  );
}
