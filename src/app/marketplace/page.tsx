import React, { Suspense } from "react";
import { getSafeErrorMessage } from "@/lib/api-error";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import {
  getCuratedTemplates,
  getPublicMarketplaceNodes,
} from "@/lib/marketplace";
import {
  toPublicCuratedTemplate,
  type PublicCuratedTemplateDoc,
} from "@/lib/public-docs";
import { MarketplaceClient } from "./marketplace-client";

export const dynamic = "force-dynamic";

export default async function MarketplacePage() {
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
      "Curated templates could not be loaded. You can still deploy using a custom Docker image."
    );
  }

  return (
    <Suspense fallback={null}>
      <MarketplaceClient
        initialNodes={initialNodes}
        initialGeneratedAt={initialGeneratedAt}
        initialTemplates={initialTemplates}
        initialError={initialError}
        initialTemplatesWarning={initialTemplatesWarning}
      />
    </Suspense>
  );
}
