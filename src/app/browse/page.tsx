import React, { Suspense } from "react";
import type { Metadata } from "next";
import { getSafeErrorMessage } from "@/lib/api-error";
import { BRAND } from "@/lib/brand";
import { CUSTOM_DOCKER_ENABLED } from "@/lib/features";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import {
  getCuratedTemplates,
  getPublicMarketplaceNodes,
} from "@/lib/marketplace";
import {
  toPublicCuratedTemplate,
  type PublicCuratedTemplateDoc,
} from "@/lib/public-docs";
import { BrowseClient } from "./browse-client";
import { BrowsePageSkeleton } from "./browse-skeleton";

export const dynamic = "force-dynamic";

const pageTitle = `Browse Live GPUs — ${BRAND.name}`;
const pageDescription =
  "Browse live Secure-tier NVIDIA H100, H200, B200, and RTX 4090/5090 GPU nodes with real-time hourly pricing, VRAM, interconnect, and one-click AI templates.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: {
    canonical: "/browse",
  },
  openGraph: {
    type: "website",
    url: "/browse",
    siteName: BRAND.name,
    title: pageTitle,
    description: pageDescription,
  },
  twitter: {
    card: "summary_large_image",
    title: pageTitle,
    description: pageDescription,
  },
};

export default async function BrowsePage() {
  const [gpuResult, tplResult] = await Promise.allSettled([
    getPublicMarketplaceNodes(false),
    getCuratedTemplates(),
  ]);

  let initialNodes: PublicMarketplaceGpuNode[] = [];
  let initialGeneratedAt: string | null = null;
  let initialError: string | null = null;

  if (gpuResult.status === "fulfilled") {
    initialNodes = gpuResult.value.nodes;
    initialGeneratedAt = gpuResult.value.generatedAt;
  } else {
    initialError = getSafeErrorMessage(
      gpuResult.reason,
      "Unable to load GPU inventory. Please try again."
    );
  }

  let initialTemplates: PublicCuratedTemplateDoc[] = [];
  let initialTemplatesWarning: string | null = null;

  if (tplResult.status === "fulfilled") {
    initialTemplates = tplResult.value.map(toPublicCuratedTemplate);
  } else {
    initialTemplatesWarning = getSafeErrorMessage(
      tplResult.reason,
      CUSTOM_DOCKER_ENABLED
        ? "Curated templates could not be loaded. You can still deploy using a custom Docker image."
        : "Curated templates could not be loaded. Please refresh and try again."
    );
  }

  return (
    <Suspense fallback={<BrowsePageSkeleton />}>
      <BrowseClient
        initialNodes={initialNodes}
        initialGeneratedAt={initialGeneratedAt}
        initialTemplates={initialTemplates}
        initialError={initialError}
        initialTemplatesWarning={initialTemplatesWarning}
      />
    </Suspense>
  );
}
