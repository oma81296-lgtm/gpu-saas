"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Clock,
  Cpu,
  Globe,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Zap,
} from "lucide-react";
import type { PublicCuratedTemplateDoc } from "@/lib/public-docs";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import { BRAND, formatUsd } from "@/lib/brand";
import { CUSTOM_DOCKER_ENABLED } from "@/lib/features";
import { isRestrictedGpuModel } from "@/lib/gpu-access";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { Badge, Button, Card, Input, Select } from "@/components/ui/primitives";
import { BrowseGridSkeleton } from "./browse-skeleton";

const DeployWizard = dynamic(
  () => import("@/components/deploy-wizard").then((m) => m.DeployWizard),
  { ssr: false }
);

const GpuRequestModal = dynamic(
  () => import("@/components/gpu-request-modal").then((m) => m.GpuRequestModal),
  { ssr: false }
);

export type BrowseSortBy =
  | "price_asc"
  | "price_desc"
  | "vram_desc"
  | "rel_desc";

const VALID_SORTS = new Set<BrowseSortBy>([
  "price_asc",
  "price_desc",
  "vram_desc",
  "rel_desc",
]);

const VALID_MIN_VRAMS = new Set([0, 24, 48, 80]);
const VALID_MIN_RAMS = new Set([0, 64, 128, 256, 512, 1024]);

const STALE_THRESHOLD_MS = 3 * 60_000;
const AUTO_REFRESH_THRESHOLD_MS = 2 * 60_000;

function parseSortParam(raw: string | null): BrowseSortBy {
  if (raw && VALID_SORTS.has(raw as BrowseSortBy)) {
    return raw as BrowseSortBy;
  }
  return "price_asc";
}

function parseNonNegIntParam(raw: string | null): number {
  if (!raw) return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseMinVramParam(raw: string | null): number {
  const n = parseNonNegIntParam(raw);
  return VALID_MIN_VRAMS.has(n) ? n : 0;
}

function parseMinRamParam(raw: string | null): number {
  const n = parseNonNegIntParam(raw);
  return VALID_MIN_RAMS.has(n) ? n : 0;
}

function formatDiskLabel(diskType: string | undefined): string {
  const normalized = (diskType || "").trim().toUpperCase();
  if (!normalized || normalized === "UNKNOWN") return "Disk";
  if (normalized === "NVME") return "NVMe";
  return normalized;
}

interface BrowseRefreshResult {
  nodes: PublicMarketplaceGpuNode[];
  generatedAt: string | null;
  templates: PublicCuratedTemplateDoc[] | null;
  templatesWarning: string | null;
}

async function fetchBrowseInventory(
  forceRefresh: boolean,
  shouldFetchTemplates: boolean,
  signal: AbortSignal
): Promise<BrowseRefreshResult> {
  const gpuPromise = fetch(`/api/gpus${forceRefresh ? "?refresh=1" : ""}`, {
    signal,
  });
  const tplPromise = shouldFetchTemplates
    ? fetch("/api/templates", { signal })
    : null;

  const [gpuResult, tplResult] = await Promise.allSettled([
    gpuPromise,
    tplPromise ?? Promise.resolve(null),
  ]);

  if (gpuResult.status === "rejected") {
    throw gpuResult.reason;
  }

  const gpuRes = gpuResult.value;
  const gpuData = (await gpuRes.json().catch(() => ({}))) as {
    nodes?: PublicMarketplaceGpuNode[];
    generatedAt?: string;
    error?: string;
  };

  if (!gpuRes.ok) {
    throw new Error(
      gpuData.error || `Failed to load GPU inventory (HTTP ${gpuRes.status}).`
    );
  }

  let templates: PublicCuratedTemplateDoc[] | null = null;
  let templatesWarning: string | null = null;

  if (shouldFetchTemplates) {
    if (tplResult.status === "fulfilled" && tplResult.value) {
      const tplRes = tplResult.value;
      const tplData = (await tplRes.json().catch(() => ({}))) as {
        templates?: PublicCuratedTemplateDoc[];
        error?: string;
      };
      if (tplRes.ok) {
        templates = tplData.templates || [];
      } else {
        templatesWarning =
          tplData.error ||
          (CUSTOM_DOCKER_ENABLED
            ? "Curated templates could not be loaded. You can still deploy using a custom Docker image."
            : "Curated templates could not be loaded. Please refresh and try again.");
      }
    } else if (!signal.aborted) {
      templatesWarning = CUSTOM_DOCKER_ENABLED
        ? "Curated templates could not be loaded. You can still deploy using a custom Docker image."
        : "Curated templates could not be loaded. Please refresh and try again.";
    }
  }

  return {
    nodes: gpuData.nodes || [],
    generatedAt: gpuData.generatedAt || null,
    templates,
    templatesWarning,
  };
}

export interface BrowseClientProps {
  initialNodes: PublicMarketplaceGpuNode[];
  initialGeneratedAt: string | null;
  initialTemplates: PublicCuratedTemplateDoc[];
  initialError: string | null;
  initialTemplatesWarning: string | null;
}

export function BrowseClient({
  initialNodes,
  initialGeneratedAt,
  initialTemplates,
  initialError,
  initialTemplatesWarning,
}: BrowseClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, refreshProfile } = useAuth();

  const approvedGpuNodeIdSet = useMemo(
    () => new Set(user?.approvedGpuNodeIds || []),
    [user?.approvedGpuNodeIds]
  );
  const pendingGpuNodeIdSet = useMemo(
    () => new Set(user?.pendingGpuRequestNodeIds || []),
    [user?.pendingGpuRequestNodeIds]
  );

  const [nodes, setNodes] = useState<PublicMarketplaceGpuNode[]>(initialNodes);
  const [templates, setTemplates] =
    useState<PublicCuratedTemplateDoc[]>(initialTemplates);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [templatesWarning, setTemplatesWarning] = useState<string | null>(
    initialTemplatesWarning
  );
  const [generatedAt, setGeneratedAt] = useState<string | null>(
    initialGeneratedAt
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [selectedNode, setSelectedNode] =
    useState<PublicMarketplaceGpuNode | null>(null);
  const [requestNode, setRequestNode] =
    useState<PublicMarketplaceGpuNode | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const initialStaleCleanedRef = useRef(false);

  // Local input state for lag-free typing, synced with URL `q` param
  const urlSearch = searchParams.get("q") ?? "";
  const [search, setSearch] = useState(urlSearch);
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  if (urlSearch !== prevUrlSearch) {
    setPrevUrlSearch(urlSearch);
    setSearch(urlSearch);
  }

  const uniqueModels = useMemo(
    () => Array.from(new Set(nodes.map((n) => n.gpuModel))).sort(),
    [nodes]
  );

  const uniqueCounts = useMemo(
    () =>
      Array.from(
        new Set(nodes.map((n) => n.availableGpuCount).filter((c) => c > 0))
      ).sort((a, b) => a - b),
    [nodes]
  );

  // Derive select filters directly from URL searchParams and guard against stale values
  const rawGpuFilter = searchParams.get("gpu") || "ALL";
  const gpuFilter =
    rawGpuFilter !== "ALL" &&
    (nodes.length === 0 || uniqueModels.includes(rawGpuFilter))
      ? rawGpuFilter
      : "ALL";

  const rawGpuCountFilter = parseNonNegIntParam(searchParams.get("count"));
  const gpuCountFilter =
    rawGpuCountFilter > 0 &&
    (nodes.length === 0 || uniqueCounts.includes(rawGpuCountFilter))
      ? rawGpuCountFilter
      : 0;

  const minVram = parseMinVramParam(searchParams.get("vram"));
  const minRam = parseMinRamParam(searchParams.get("ram"));
  const sortBy = parseSortParam(searchParams.get("sort"));

  const updateUrlParams = useCallback(
    (updates: {
      q?: string;
      gpu?: string;
      count?: number;
      vram?: number;
      ram?: number;
      sort?: BrowseSortBy;
    }) => {
      const next = new URLSearchParams(searchParams.toString());

      if ("q" in updates) {
        const trimmed = (updates.q ?? "").trim();
        if (trimmed) next.set("q", trimmed);
        else next.delete("q");
      }
      if ("gpu" in updates) {
        if (updates.gpu && updates.gpu !== "ALL") next.set("gpu", updates.gpu);
        else next.delete("gpu");
      }
      if ("count" in updates) {
        if (updates.count && updates.count > 0) {
          next.set("count", String(updates.count));
        } else {
          next.delete("count");
        }
      }
      if ("vram" in updates) {
        if (updates.vram && updates.vram > 0) {
          next.set("vram", String(updates.vram));
        } else {
          next.delete("vram");
        }
      }
      if ("ram" in updates) {
        if (updates.ram && updates.ram > 0) {
          next.set("ram", String(updates.ram));
        } else {
          next.delete("ram");
        }
      }
      if ("sort" in updates) {
        if (updates.sort && updates.sort !== "price_asc") {
          next.set("sort", updates.sort);
        } else {
          next.delete("sort");
        }
      }

      const qs = next.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      router.replace(target, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  // Clean up stale URL filter params on initial SSR hydration if a linked filter is out of stock
  useEffect(() => {
    if (initialStaleCleanedRef.current || nodes.length === 0) return;
    initialStaleCleanedRef.current = true;

    const staleUpdates: { gpu?: string; count?: number } = {};

    if (rawGpuFilter !== "ALL" && !uniqueModels.includes(rawGpuFilter)) {
      staleUpdates.gpu = "ALL";
    }
    if (rawGpuCountFilter > 0 && !uniqueCounts.includes(rawGpuCountFilter)) {
      staleUpdates.count = 0;
    }

    if (Object.keys(staleUpdates).length > 0) {
      updateUrlParams(staleUpdates);
    }
  }, [
    nodes.length,
    rawGpuCountFilter,
    rawGpuFilter,
    uniqueCounts,
    uniqueModels,
    updateUrlParams,
  ]);

  const handleSearchChange = useCallback(
    (value: string) => {
      setSearch(value);
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
      searchDebounceRef.current = window.setTimeout(() => {
        updateUrlParams({ q: value });
      }, 200);
    },
    [updateUrlParams]
  );

  // Only actual filters (not sort order) count as active filters
  const hasActiveFilters =
    search.trim() !== "" ||
    gpuFilter !== "ALL" ||
    gpuCountFilter > 0 ||
    minVram > 0 ||
    minRam > 0;

  const resetFilters = useCallback(() => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
    }
    setSearch("");
    updateUrlParams({
      q: "",
      gpu: "ALL",
      count: 0,
      vram: 0,
      ram: 0,
    });
  }, [updateUrlParams]);

  const loadData = useCallback(
    async (forceRefresh = true, options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setRefreshing(true);
        setError(null);
      }

      // Avoid re-fetching templates on inventory refresh unless they failed to load previously
      const shouldFetchTemplates =
        templates.length === 0 || templatesWarning !== null;
      if (shouldFetchTemplates && !silent) {
        setTemplatesWarning(null);
      }

      try {
        const result = await fetchBrowseInventory(
          forceRefresh,
          shouldFetchTemplates,
          controller.signal
        );
        if (controller.signal.aborted) return;

        setNodes(result.nodes);
        setGeneratedAt(result.generatedAt);
        setNowMs(Date.now());
        setError(null);
        if (result.templates !== null) {
          setTemplates(result.templates);
        }
        if (shouldFetchTemplates) {
          setTemplatesWarning(result.templatesWarning);
        }
        // Keep user's GPU approval status & balance in sync on manual refresh
        if (forceRefresh && !silent) {
          void refreshProfile();
        }

        // Remove stale filter params from URL if selected model or count is no longer in stock
        const nextModels = new Set(result.nodes.map((n) => n.gpuModel));
        const nextCounts = new Set(
          result.nodes.map((n) => n.availableGpuCount).filter((c) => c > 0)
        );

        const staleUpdates: { gpu?: string; count?: number } = {};
        if (rawGpuFilter !== "ALL" && !nextModels.has(rawGpuFilter)) {
          staleUpdates.gpu = "ALL";
        }
        if (rawGpuCountFilter > 0 && !nextCounts.has(rawGpuCountFilter)) {
          staleUpdates.count = 0;
        }
        if (Object.keys(staleUpdates).length > 0) {
          updateUrlParams(staleUpdates);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!silent) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load GPU inventory. Please try again."
          );
        }
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      rawGpuCountFilter,
      rawGpuFilter,
      refreshProfile,
      templates.length,
      templatesWarning,
      updateUrlParams,
    ]
  );

  // Periodically tick clock to evaluate inventory staleness
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Refresh user profile on mount so newly approved/revoked GPU access reflects immediately
  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  // Silently refresh when user returns to a tab with aging inventory (and always refresh user profile)
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      void refreshProfile();
      const generatedMs = generatedAt ? Date.parse(generatedAt) : 0;
      const ageMs = generatedMs > 0 ? Date.now() - generatedMs : Infinity;
      if (ageMs >= AUTO_REFRESH_THRESHOLD_MS) {
        void loadData(false, { silent: true });
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [generatedAt, loadData, refreshProfile]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  const isStale = useMemo(() => {
    if (!generatedAt) return false;
    const ts = Date.parse(generatedAt);
    return Number.isFinite(ts) && nowMs - ts >= STALE_THRESHOLD_MS;
  }, [generatedAt, nowMs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return nodes
      .filter((n) => {
        if (gpuFilter !== "ALL" && n.gpuModel !== gpuFilter) return false;
        if (gpuCountFilter > 0 && n.availableGpuCount !== gpuCountFilter) {
          return false;
        }
        if (n.vramPerGpuGb < minVram) return false;
        if (n.ramGb < minRam) return false;
        if (
          q &&
          !`${n.gpuModel} ${n.country} ${n.city} ${n.interconnect || ""} ${n.diskType || ""}`
            .toLowerCase()
            .includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "price_asc")
          return a.retailPricePerGpuHr - b.retailPricePerGpuHr;
        if (sortBy === "price_desc")
          return b.retailPricePerGpuHr - a.retailPricePerGpuHr;
        if (sortBy === "vram_desc") return b.vramPerGpuGb - a.vramPerGpuGb;
        return (b.reliabilityScore || 0) - (a.reliabilityScore || 0);
      });
  }, [nodes, gpuFilter, gpuCountFilter, minVram, minRam, search, sortBy]);

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Browse GPUs
              </h1>
              <Badge variant="emerald">
                <ShieldCheck className="h-3 w-3" />
                {filtered.length} {filtered.length === 1 ? "node" : "nodes"}
              </Badge>
            </div>
            <p className="text-sm text-zinc-400 mt-1">{BRAND.tagline}</p>
          </div>
          <div className="inline-flex items-center self-start sm:self-auto rounded-lg border border-zinc-800/90 bg-zinc-900/80 shadow-xs overflow-hidden">
            {generatedAt && (
              <>
                <div
                  className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-400"
                  title={
                    isStale
                      ? "Inventory snapshot is over 3 minutes old — click Refresh for latest availability"
                      : "Live Secure-tier inventory timestamp"
                  }
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      isStale
                        ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)]"
                        : "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]"
                    }`}
                    aria-hidden="true"
                  />
                  <span className={isStale ? "text-amber-300" : "text-zinc-500"}>
                    {isStale ? "Stale" : "Updated"}
                  </span>
                  <span
                    className="font-mono font-medium text-zinc-200 tabular-nums"
                    suppressHydrationWarning
                  >
                    {new Date(generatedAt).toLocaleTimeString()}
                  </span>
                </div>
                <div
                  className="h-4 w-px bg-zinc-800 shrink-0"
                  aria-hidden="true"
                />
              </>
            )}
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800/80 hover:text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-emerald-400 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Filters */}
        <Card className="p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            <div className="relative">
              <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-2.5" />
              <Input
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search GPU, city, country..."
                aria-label="Search GPUs by model, city, country, or interconnect"
                className="pl-9"
              />
            </div>

            <Select
              value={gpuFilter}
              onChange={(e) => updateUrlParams({ gpu: e.target.value })}
              aria-label="Filter by GPU model"
            >
              <option value="ALL">All GPU Models</option>
              {uniqueModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>

            <Select
              value={String(gpuCountFilter)}
              onChange={(e) =>
                updateUrlParams({ count: Number(e.target.value) })
              }
              aria-label="Filter by GPU count"
            >
              <option value="0">Any GPU Count</option>
              {uniqueCounts.map((cnt) => (
                <option key={cnt} value={cnt}>
                  {cnt}x {cnt === 1 ? "GPU" : "GPUs"}
                </option>
              ))}
            </Select>

            <Select
              value={String(minVram)}
              onChange={(e) =>
                updateUrlParams({ vram: Number(e.target.value) })
              }
              aria-label="Filter by minimum vRAM per GPU"
            >
              <option value="0">Any vRAM / GPU</option>
              <option value="24">≥ 24 GB / GPU</option>
              <option value="48">≥ 48 GB / GPU</option>
              <option value="80">≥ 80 GB / GPU</option>
            </Select>

            <Select
              value={String(minRam)}
              onChange={(e) =>
                updateUrlParams({ ram: Number(e.target.value) })
              }
              aria-label="Filter by minimum system RAM"
            >
              <option value="0">Any System RAM</option>
              <option value="64">≥ 64 GB RAM</option>
              <option value="128">≥ 128 GB RAM</option>
              <option value="256">≥ 256 GB RAM</option>
              <option value="512">≥ 512 GB RAM</option>
              <option value="1024">≥ 1 TB RAM</option>
            </Select>

            <Select
              value={sortBy}
              onChange={(e) =>
                updateUrlParams({
                  sort: e.target.value as BrowseSortBy,
                })
              }
              aria-label="Sort GPU nodes"
            >
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="vram_desc">VRAM: High to Low</option>
              <option value="rel_desc">Reliability: Highest</option>
            </Select>
          </div>

          {hasActiveFilters && (
            <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3">
              <span className="text-xs text-zinc-400">
                Showing {filtered.length} of {nodes.length} nodes
              </span>
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </Button>
            </div>
          )}
        </Card>

        {/* Error / Warning Banners */}
        {error && nodes.length > 0 && (
          <Card className="border-red-500/40 bg-red-500/10 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-sm text-red-200">
              <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error} Showing last loaded inventory.</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadData(true)}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Retry
            </Button>
          </Card>
        )}

        {templatesWarning && !error && (
          <Card className="border-amber-500/40 bg-amber-500/10 p-3.5 flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>{templatesWarning}</span>
          </Card>
        )}

        {/* Grid */}
        {loading ? (
          <BrowseGridSkeleton />
        ) : error && nodes.length === 0 ? (
          <Card className="border-red-500/40 bg-red-500/10 p-10 text-center space-y-3">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-red-500/15 border border-red-500/30 text-red-400 mx-auto">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">
                Failed to load GPU inventory
              </h2>
              <p className="text-sm text-red-200/90 max-w-md mx-auto">
                {error}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadData(true)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try Again
            </Button>
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="p-12 text-center space-y-3">
            <p className="text-zinc-400">
              No Secure-tier GPUs match your current filters.
            </p>
            {hasActiveFilters && (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Filters
              </Button>
            )}
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((node) => {
              const restricted = isRestrictedGpuModel(node.gpuModel);
              const isApproved = restricted && approvedGpuNodeIdSet.has(node.id);
              const isPending =
                restricted && !isApproved && pendingGpuNodeIdSet.has(node.id);
              const requiresRequest = restricted && !isApproved;

              return (
              <Card
                key={node.id}
                className="p-5 flex flex-col justify-between hover:border-emerald-500/50 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
                        <h3 className="flex flex-wrap items-baseline gap-1.5 font-semibold text-white">
                          <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[1.08rem] font-bold leading-none text-emerald-300 tabular-nums">
                            {node.availableGpuCount}x
                          </span>
                          <span>{node.gpuModel}</span>
                        </h3>
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5 flex items-center gap-1">
                        <Globe className="h-3 w-3" />
                        {node.city
                          ? `${node.city}, ${node.country}`
                          : node.country}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums">
                        {formatUsd(node.retailPricePerGpuHr)}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        per GPU / hr
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 rounded-lg bg-zinc-950/70 border border-zinc-800/80 p-2.5 text-center">
                    <div>
                      <div className="text-[11px] text-zinc-500">VRAM</div>
                      <div className="text-xs font-mono font-medium text-zinc-200">
                        {node.vramPerGpuGb} GB
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">vCPU</div>
                      <div className="text-xs font-mono font-medium text-zinc-200">
                        {node.cpuCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">RAM</div>
                      <div className="text-xs font-mono font-medium text-zinc-200">
                        {node.ramGb} GB
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500">
                        {formatDiskLabel(node.diskType)}
                      </div>
                      <div className="text-xs font-mono font-medium text-zinc-200">
                        {Math.round(node.diskFreeGb)} GB
                      </div>
                    </div>
                  </div>

                  {(node.interconnect || node.cudaDriver) && (
                    <div className="flex flex-wrap gap-1.5">
                      {node.interconnect && (
                        <Badge variant="cyan">
                          {node.interconnect.toUpperCase()}
                        </Badge>
                      )}
                      {node.cudaDriver && (
                        <Badge>CUDA {node.cudaDriver}</Badge>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
                  <div className="text-xs text-zinc-400 font-mono tabular-nums">
                    {node.availableGpuCount > 1 ? (
                      <>
                        <span className="text-zinc-500">
                          {node.availableGpuCount}x total:{" "}
                        </span>
                        <span className="font-semibold text-zinc-200">
                          {formatUsd(node.retailPricePerNodeHr)}/hr
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-zinc-500">Total: </span>
                        <span className="font-semibold text-zinc-200">
                          {formatUsd(node.retailPricePerNodeHr)}/hr
                        </span>
                      </>
                    )}
                  </div>
                  {requiresRequest ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 hover:text-amber-200"
                      onClick={() => setRequestNode(node)}
                    >
                      {isPending ? (
                        <>
                          <Clock className="h-3.5 w-3.5" />
                          Requested
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          Request
                        </>
                      )}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => setSelectedNode(node)}>
                      <Zap className="h-3.5 w-3.5" />
                      Deploy
                    </Button>
                  )}
                </div>
              </Card>
              );
            })}
          </div>
        )}
      </div>

      {selectedNode && (
        <DeployWizard
          key={selectedNode.id}
          node={selectedNode}
          templates={templates}
          onClose={() => setSelectedNode(null)}
        />
      )}

      {requestNode && (
        <GpuRequestModal
          key={requestNode.id}
          node={requestNode}
          onClose={() => setRequestNode(null)}
        />
      )}
    </AppShell>
  );
}
