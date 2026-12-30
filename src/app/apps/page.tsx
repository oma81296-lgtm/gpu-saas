import React, { Suspense } from "react";
import type { Metadata } from "next";
import { getSafeErrorMessage } from "@/lib/api-error";
import { BRAND } from "@/lib/brand";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import {
  getCuratedTemplates,
  getPublicMarketplaceNodes,
} from "@/lib/marketplace";
import {
  toPublicCuratedTemplate,
  type PublicCuratedTemplateDoc,
} from "@/lib/public-docs";
import { AppsClient } from "./apps-client";
import { AppsPageSkeleton } from "./apps-skeleton";

export const dynamic = "force-dynamic";

const pageTitle = `Deploy AI Apps — ${BRAND.name}`;
const pageDescription =
  "Launch one-click AI apps like ComfyUI, vLLM, Ollama, and Ostris AI Toolkit on Secure-tier GPUs with instant web access URLs and zero SSH setup.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: {
    canonical: "/apps",
  },
  openGraph: {
    type: "website",
    url: "/apps",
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

export default async function AppsPage() {
  const [tplResult, gpuResult] = await Promise.allSettled([
    getCuratedTemplates(),
    getPublicMarketplaceNodes(false),
  ]);

  let initialApps: PublicCuratedTemplateDoc[] = [];
  let initialAppsError: string | null = null;

  if (tplResult.status === "fulfilled") {
    initialApps = tplResult.value
      .filter((t) => t.category === "ai_app")
      .map(toPublicCuratedTemplate);
  } else {
    initialAppsError = getSafeErrorMessage(
      tplResult.reason,
      "Unable to load AI apps catalog. Please refresh and try again."
    );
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
    <Suspense fallback={<AppsPageSkeleton />}>
      <AppsClient
        initialApps={initialApps}
        initialNodes={initialNodes}
        initialGeneratedAt={initialGeneratedAt}
        initialAppsError={initialAppsError}
        initialGpuError={initialGpuError}
      />
    </Suspense>
  );
}
