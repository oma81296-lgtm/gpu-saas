import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, PricingRuleDoc } from "./appwrite/config";
import { createAdminAppwrite, isAppwriteServerConfigured } from "./appwrite/server";
import type { LiumPublicNode, MarketplaceGpuNode } from "./lium/types";

export const DEFAULT_MARKUP_PERCENT = 20;
export const DEFAULT_MIN_RELIABILITY = 90;
export const WHOLESALE_STORAGE_GB_HR_USD = 0.00005; // Lium's published volume/backup storage rate
const EXCLUDED_GPU_MODELS = ["cmp 170hx", "graphics device"];

type PricingRuleWithMeta = PricingRuleDoc & {
  $updatedAt?: string;
  $createdAt?: string;
};

function sortRulesMostRecentFirst(rules: PricingRuleDoc[]): PricingRuleDoc[] {
  return [...rules].sort((a, b) => {
    const aMeta = a as PricingRuleWithMeta;
    const bMeta = b as PricingRuleWithMeta;
    const aTime = Date.parse(aMeta.$updatedAt || aMeta.$createdAt || "") || 0;
    const bTime = Date.parse(bMeta.$updatedAt || bMeta.$createdAt || "") || 0;
    return bTime - aTime;
  });
}

export function getGlobalMarkupPercent(rules: PricingRuleDoc[]): number {
  const ordered = sortRulesMostRecentFirst(
    rules.filter((r) => r.enabled !== false)
  );
  const globalRule = ordered.find((r) => r.scope === "global");
  return typeof globalRule?.markup_percent === "number" &&
    Number.isFinite(globalRule.markup_percent)
    ? globalRule.markup_percent
    : DEFAULT_MARKUP_PERCENT;
}

export function getStorageMarkupPercent(rules: PricingRuleDoc[]): number {
  const ordered = sortRulesMostRecentFirst(
    rules.filter((r) => r.enabled !== false)
  );
  const storageRule = ordered.find((r) => r.scope === "storage");
  if (
    typeof storageRule?.markup_percent === "number" &&
    Number.isFinite(storageRule.markup_percent)
  ) {
    return storageRule.markup_percent;
  }
  return getGlobalMarkupPercent(rules);
}

export function computeStorageMonthlyRateUsd(rules: PricingRuleDoc[]): number {
  const markupPercent = getStorageMarkupPercent(rules);
  return Number(
    (WHOLESALE_STORAGE_GB_HR_USD * 730 * (1 + markupPercent / 100)).toFixed(4)
  );
}

export interface LiveGpuModelSummary {
  gpuModel: string;
  nodeCount: number;
  totalGpus: number;
  minWholesalePerGpuHr: number;
}

/**
 * Summarizes live Secure-tier full-host GPU models from the Lium feed
 * (before reliability filtering) so the admin UI can offer exact model names
 * and show how many live nodes each pricing rule matches.
 */
export function getLiveGpuModelSummaries(
  nodes: LiumPublicNode[]
): LiveGpuModelSummary[] {
  const byModel = new Map<string, LiveGpuModelSummary>();

  for (const node of nodes) {
    if (!node.available_now) continue;
    if ((node.tier || "").toLowerCase() !== "secure") continue;
    if (node.removal_at || node.scheduled_notice) continue;
    if (!node.gpu_model || typeof node.price_per_gpu_hour !== "number") continue;

    const normalizedGpuModel = node.gpu_model.trim().toLowerCase();
    if (EXCLUDED_GPU_MODELS.some((m) => normalizedGpuModel.includes(m))) {
      continue;
    }

    const totalGpuCount = node.gpu_count ?? 0;
    const availableGpuCount = node.available_gpu_count ?? totalGpuCount;
    if (totalGpuCount <= 0 || availableGpuCount < totalGpuCount) continue;

    const existing = byModel.get(normalizedGpuModel);
    if (!existing) {
      byModel.set(normalizedGpuModel, {
        gpuModel: node.gpu_model.trim(),
        nodeCount: 1,
        totalGpus: totalGpuCount,
        minWholesalePerGpuHr: node.price_per_gpu_hour,
      });
    } else {
      existing.nodeCount += 1;
      existing.totalGpus += totalGpuCount;
      existing.minWholesalePerGpuHr = Math.min(
        existing.minWholesalePerGpuHr,
        node.price_per_gpu_hour
      );
    }
  }

  return Array.from(byModel.values()).sort((a, b) =>
    a.gpuModel.localeCompare(b.gpuModel)
  );
}

export async function getActivePricingRules(): Promise<PricingRuleDoc[]> {
  if (!isAppwriteServerConfigured()) {
    return [
      {
        $id: "default_fallback",
        scope: "global",
        gpu_model: null,
        markup_percent: DEFAULT_MARKUP_PERCENT,
        min_reliability_score: DEFAULT_MIN_RELIABILITY,
        enabled: true,
      },
    ];
  }

  try {
    const { databases } = createAdminAppwrite();
    const res = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pricingRules,
      [Query.equal("enabled", true), Query.limit(100)]
    );
    return res.documents as unknown as PricingRuleDoc[];
  } catch {
    return [
      {
        $id: "default_fallback",
        scope: "global",
        gpu_model: null,
        markup_percent: DEFAULT_MARKUP_PERCENT,
        min_reliability_score: DEFAULT_MIN_RELIABILITY,
        enabled: true,
      },
    ];
  }
}

export function resolveRuleForGpu(
  gpuModel: string,
  rules: PricingRuleDoc[]
): { markupPercent: number; minReliability: number } {
  const normalized = gpuModel.trim().toLowerCase();
  const activeOrdered = sortRulesMostRecentFirst(
    rules.filter((r) => r.enabled !== false)
  );
  const specific = activeOrdered.find(
    (r) =>
      r.scope === "gpu_model" &&
      r.gpu_model &&
      r.gpu_model.trim().toLowerCase() === normalized
  );
  const globalRule = activeOrdered.find((r) => r.scope === "global");

  const markupPercent =
    typeof specific?.markup_percent === "number" &&
    Number.isFinite(specific.markup_percent)
      ? specific.markup_percent
      : typeof globalRule?.markup_percent === "number" &&
          Number.isFinite(globalRule.markup_percent)
        ? globalRule.markup_percent
        : DEFAULT_MARKUP_PERCENT;

  const minReliability =
    typeof specific?.min_reliability_score === "number" &&
    Number.isFinite(specific.min_reliability_score)
      ? specific.min_reliability_score
      : typeof globalRule?.min_reliability_score === "number" &&
          Number.isFinite(globalRule.min_reliability_score)
        ? globalRule.min_reliability_score
        : DEFAULT_MIN_RELIABILITY;

  return {
    markupPercent,
    minReliability,
  };
}

/**
 * Applies VoltGPU marketplace policy:
 *  - Secure tier ONLY (hides Spot nodes)
 *  - Available right now
 *  - Excludes nodes scheduled for removal or maintenance (`removal_at` / `scheduled_notice`)
 *  - Excludes blocked GPU models (e.g. CMP 170HX, Graphics Device)
 *  - Full-host rentals ONLY (excludes partially rented split nodes where
 *    available_gpu_count < gpu_count so listed CPU/RAM/disk always match)
 *  - Meets minimum reliability score (when score is present)
 *  - Applies configurable global or per-GPU markup
 */
export function buildMarketplaceNodes(
  nodes: LiumPublicNode[],
  rules: PricingRuleDoc[]
): MarketplaceGpuNode[] {
  const result: MarketplaceGpuNode[] = [];

  for (const node of nodes) {
    if (!node.available_now) continue;
    if ((node.tier || "").toLowerCase() !== "secure") continue;
    if (node.removal_at || node.scheduled_notice) continue;
    if (!node.gpu_model || typeof node.price_per_gpu_hour !== "number") continue;
    const normalizedGpuModel = node.gpu_model.trim().toLowerCase();
    if (EXCLUDED_GPU_MODELS.some((m) => normalizedGpuModel.includes(m))) {
      continue;
    }

    // Exclude partially rented split nodes so users always get full-host specs.
    const totalGpuCount = node.gpu_count ?? 0;
    const availableGpuCount = node.available_gpu_count ?? totalGpuCount;
    if (totalGpuCount <= 0 || availableGpuCount < totalGpuCount) continue;

    const { markupPercent, minReliability } = resolveRuleForGpu(
      node.gpu_model,
      rules
    );

    if (
      typeof node.reliability_score === "number" &&
      node.reliability_score < minReliability
    ) {
      continue;
    }

    const gpuCount = totalGpuCount;
    const wholesalePerGpu = node.price_per_gpu_hour;
    const retailPerGpu = Number(
      (wholesalePerGpu * (1 + markupPercent / 100)).toFixed(2)
    );
    const retailPerNode = Number((retailPerGpu * gpuCount).toFixed(2));

    result.push({
      id: node.id,
      gpuModel: node.gpu_model,
      gpuCount,
      availableGpuCount: gpuCount,
      // Enforce full-host rental for now; switch back to `node.min_rentable_gpu_count || 1`
      // once per-split allocation quoting is enabled on marketplace cards.
      minRentableGpuCount: gpuCount,
      vramPerGpuGb: node.gpu_memory_gb || 0,
      cpuCount: node.cpu_count || 0,
      ramGb: node.ram_gb || 0,
      diskFreeGb: node.disk_free_gb || node.disk_gb || 0,
      diskType: (node.disk_type || "nvme").toUpperCase(),
      networkDownMbps: Math.round(node.network_download_mbps || 0),
      networkUpMbps: Math.round(node.network_upload_mbps || 0),
      reliabilityScore: node.reliability_score ?? null,
      interconnect: node.gpu_interconnect ?? null,
      cudaDriver: node.cuda_driver ?? null,
      country: node.country || "Unknown",
      countryCode: node.country_code || "",
      city: node.city || "",
      wholesalePricePerGpuHr: wholesalePerGpu,
      retailPricePerGpuHr: retailPerGpu,
      retailPricePerNodeHr: retailPerNode,
      markupPercent,
    });
  }

  return result.sort((a, b) => a.retailPricePerGpuHr - b.retailPricePerGpuHr);
}
