"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  Clock,
  Cpu,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Star,
  Wallet,
  Wand2,
} from "lucide-react";
import type { PublicCuratedTemplateDoc } from "@/lib/public-docs";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import { formatMicroUsd, formatUsd, usdToMicroUsd } from "@/lib/brand";
import { isRestrictedGpuModel } from "@/lib/gpu-access";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { useTopUp } from "@/components/topup-provider";
import { Badge, Button, Card, Select } from "@/components/ui/primitives";

const GpuRequestModal = dynamic(
  () =>
    import("@/components/gpu-request-modal").then((m) => m.GpuRequestModal),
  { ssr: false }
);

type GpuSortBy = "recommended" | "price_asc" | "vram_desc" | "rel_desc";

const STALE_THRESHOLD_MS = 3 * 60_000;

function isRecommendedGpuForApp(
  slug: string,
  node: PublicMarketplaceGpuNode,
  minCount: number
): boolean {
  const s = slug.toLowerCase();
  const model = node.gpuModel.toLowerCase();

  if (s.includes("aitoolkit") || s.includes("lora")) {
    // Ostris AI Toolkit runs single-GPU LoRA training: 24GB–80GB sweet-spot cards
    if (minCount !== 1 || node.vramPerGpuGb < 24) return false;
    return (
      model.includes("4090") ||
      model.includes("5090") ||
      model.includes("l40s") ||
      model.includes("6000 ada") ||
      model.includes("pro 6000") ||
      model.includes("a40") ||
      model.includes("h100")
    );
  }

  if (s.includes("comfy")) {
    if (minCount !== 1 || node.vramPerGpuGb < 24) return false;
    return (
      model.includes("4090") ||
      model.includes("5090") ||
      model.includes("l40s") ||
      model.includes("6000 ada")
    );
  }

  if (s.includes("vllm")) {
    return (
      node.vramPerGpuGb >= 48 ||
      model.includes("l40s") ||
      model.includes("a100") ||
      model.includes("h100") ||
      model.includes("h200") ||
      model.includes("5090")
    );
  }

  if (s.includes("ollama")) {
    if (minCount !== 1 || node.vramPerGpuGb < 24) return false;
    return (
      model.includes("4090") ||
      model.includes("5090") ||
      model.includes("l40s") ||
      model.includes("6000 ada")
    );
  }

  return false;
}

const PORT_HINTS: Record<number, string> = {
  8000: "API",
  8188: "ComfyUI",
  8675: "AI Toolkit",
  11434: "Ollama",
  7860: "Web UI",
  3000: "Web App",
  8080: "Web UI",
};

function parsePortList(raw: string | null | undefined): number[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((p) => parseInt(p.trim(), 10))
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535)
    )
  );
}

function getAppIcon(slug: string) {
  const s = slug.toLowerCase();
  if (s.includes("comfy")) return Palette;
  if (s.includes("aitoolkit") || s.includes("lora")) return Wand2;
  if (s.includes("vllm") || s.includes("ollama")) return Bot;
  return Sparkles;
}

function getMinCompatibleGpuCount(
  node: PublicMarketplaceGpuNode,
  minVramGb: number
): number | null {
  const minRentable = Math.max(1, node.minRentableGpuCount || 1);
  const maxRentable = Math.max(minRentable, node.availableGpuCount || 1);
  if (minVramGb <= 0) return minRentable;
  const needed = Math.ceil(minVramGb / Math.max(1, node.vramPerGpuGb));
  const count = Math.max(minRentable, needed);
  return count <= maxRentable ? count : null;
}

function generateAppPodName(slug: string): string {
  const clean = slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${clean || "app"}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export interface DeployAppClientProps {
  app: PublicCuratedTemplateDoc;
  initialNodes: PublicMarketplaceGpuNode[];
  initialGeneratedAt: string | null;
  initialGpuError: string | null;
}

export function DeployAppClient({
  app,
  initialNodes,
  initialGeneratedAt,
  initialGpuError,
}: DeployAppClientProps) {
  const router = useRouter();
  const { user, authFetch, refreshProfile } = useAuth();
  const { openTopUpModal } = useTopUp();

  const [nodes, setNodes] = useState<PublicMarketplaceGpuNode[]>(initialNodes);
  const [generatedAt, setGeneratedAt] = useState<string | null>(
    initialGeneratedAt
  );
  const [gpuError, setGpuError] = useState<string | null>(initialGpuError);
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [gpuModelFilter, setGpuModelFilter] = useState("ALL");
  const [gpuCountFilter, setGpuCountFilter] = useState<number>(0);
  const [sortBy, setSortBy] = useState<GpuSortBy>("recommended");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [gpuCount, setGpuCount] = useState<number>(1);
  const [launching, setLaunching] = useState(false);
  const [requestNode, setRequestNode] =
    useState<PublicMarketplaceGpuNode | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const initializedSelectionRef = useRef(false);

  const approvedGpuNodeIdSet = useMemo(
    () => new Set(user?.approvedGpuNodeIds || []),
    [user?.approvedGpuNodeIds]
  );
  const pendingGpuNodeIdSet = useMemo(
    () => new Set(user?.pendingGpuRequestNodeIds || []),
    [user?.pendingGpuRequestNodeIds]
  );

  const minVramGb = app.min_vram_gb || 0;

  const compatibleNodes = useMemo(() => {
    return nodes
      .map((node) => {
        const minCount = getMinCompatibleGpuCount(node, minVramGb);
        if (minCount === null) return null;
        return {
          node,
          minCount,
          recommended: isRecommendedGpuForApp(app.slug, node, minCount),
        };
      })
      .filter(
        (
          item
        ): item is {
          node: PublicMarketplaceGpuNode;
          minCount: number;
          recommended: boolean;
        } => item !== null
      );
  }, [nodes, minVramGb, app.slug]);

  const uniqueModels = useMemo(
    () =>
      Array.from(new Set(compatibleNodes.map((i) => i.node.gpuModel))).sort(),
    [compatibleNodes]
  );

  const uniqueCounts = useMemo(() => {
    const counts = new Set<number>();
    for (const { node, minCount } of compatibleNodes) {
      const max = Math.max(minCount, node.availableGpuCount || 1);
      for (let c = minCount; c <= max; c++) {
        counts.add(c);
      }
    }
    return Array.from(counts).sort((a, b) => a - b);
  }, [compatibleNodes]);

  const filteredNodes = useMemo(() => {
    return compatibleNodes
      .filter(({ node, minCount }) => {
        if (gpuModelFilter !== "ALL" && node.gpuModel !== gpuModelFilter) {
          return false;
        }
        if (gpuCountFilter > 0) {
          const max = Math.max(minCount, node.availableGpuCount || 1);
          if (gpuCountFilter < minCount || gpuCountFilter > max) {
            return false;
          }
        }
        return true;
      })
      .map((item) => ({
        ...item,
        effectiveCount: gpuCountFilter > 0 ? gpuCountFilter : item.minCount,
      }))
      .sort((a, b) => {
        if (sortBy === "recommended") {
          if (a.recommended !== b.recommended) {
            return a.recommended ? -1 : 1;
          }
          return (
            a.node.retailPricePerGpuHr * a.effectiveCount -
            b.node.retailPricePerGpuHr * b.effectiveCount
          );
        }
        if (sortBy === "vram_desc") {
          return (
            b.node.vramPerGpuGb * b.effectiveCount -
            a.node.vramPerGpuGb * a.effectiveCount
          );
        }
        if (sortBy === "rel_desc") {
          return (
            (b.node.reliabilityScore || 0) - (a.node.reliabilityScore || 0)
          );
        }
        return (
          a.node.retailPricePerGpuHr * a.effectiveCount -
          b.node.retailPricePerGpuHr * b.effectiveCount
        );
      });
  }, [compatibleNodes, gpuModelFilter, gpuCountFilter, sortBy]);

  // Pre-select cheapest unlocked recommended GPU (or cheapest unlocked compatible GPU)
  useEffect(() => {
    if (
      initializedSelectionRef.current &&
      selectedNodeId &&
      compatibleNodes.some((c) => c.node.id === selectedNodeId)
    ) {
      return;
    }

    const firstDeployable = compatibleNodes
      .slice()
      .sort((a, b) => {
        if (a.recommended !== b.recommended) {
          return a.recommended ? -1 : 1;
        }
        return (
          a.node.retailPricePerGpuHr * a.minCount -
          b.node.retailPricePerGpuHr * b.minCount
        );
      })
      .find(({ node }) => {
        const restricted = isRestrictedGpuModel(node.gpuModel);
        return !restricted || approvedGpuNodeIdSet.has(node.id);
      });

    if (firstDeployable) {
      initializedSelectionRef.current = true;
      setSelectedNodeId(firstDeployable.node.id);
      setGpuCount(firstDeployable.minCount);
    } else if (!compatibleNodes.some((c) => c.node.id === selectedNodeId)) {
      setSelectedNodeId("");
      setGpuCount(1);
    }
  }, [compatibleNodes, selectedNodeId, approvedGpuNodeIdSet]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const isStale = useMemo(() => {
    if (!generatedAt) return false;
    const ts = Date.parse(generatedAt);
    return Number.isFinite(ts) && nowMs - ts >= STALE_THRESHOLD_MS;
  }, [generatedAt, nowMs]);

  const handleRefresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRefreshing(true);

    try {
      const res = await fetch("/api/gpus?refresh=1", {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = (await res.json().catch(() => ({}))) as {
        nodes?: PublicMarketplaceGpuNode[];
        generatedAt?: string;
        error?: string;
      };
      if (res.ok) {
        setNodes(data.nodes || []);
        setGeneratedAt(data.generatedAt || null);
        setNowMs(Date.now());
        setGpuError(null);
      } else {
        setGpuError(data.error || "Failed to refresh GPU inventory.");
      }
      void refreshProfile();
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      setGpuError(
        err instanceof Error ? err.message : "Failed to refresh GPU inventory."
      );
    } finally {
      if (abortRef.current === controller) {
        setRefreshing(false);
      }
    }
  }, [refreshProfile]);

  const selectedEntry = useMemo(
    () => compatibleNodes.find((i) => i.node.id === selectedNodeId) || null,
    [compatibleNodes, selectedNodeId]
  );
  const selectedNode = selectedEntry?.node || null;

  const gpuCountOptions = useMemo(() => {
    if (!selectedEntry) return [];
    const { node, minCount } = selectedEntry;
    const max = Math.max(minCount, node.availableGpuCount || 1);
    return Array.from({ length: max - minCount + 1 }, (_, i) => minCount + i);
  }, [selectedEntry]);

  const AppIcon = getAppIcon(app.slug);
  const appPorts = parsePortList(app.default_ports);
  const webPorts = appPorts.filter((p) => p !== 22);
  const isAiToolkit =
    app.slug.toLowerCase().includes("aitoolkit") ||
    (app.docker_image || "").toLowerCase().includes("aitoolkit");

  const retailHr = selectedNode ? selectedNode.retailPricePerGpuHr * gpuCount : 0;
  const retailDay = retailHr * 24;
  const minBufferMicro = Math.ceil(usdToMicroUsd(retailHr) * 0.5);
  const hasEnoughCredits = user
    ? user.balanceMicroUsd >= minBufferMicro
    : false;
  const maxConcurrentPods = user ? (user.maxConcurrentPods ?? 2) : 2;
  const isAtPodQuota = user ? user.activePodCount >= maxConcurrentPods : false;
  const shortfallMicro = user
    ? Math.max(0, minBufferMicro - user.balanceMicroUsd)
    : 0;

  async function handleDeploy() {
    if (!selectedNode) return;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(`/apps/${app.slug}`)}`);
      return;
    }

    setLaunching(true);
    try {
      const podName = generateAppPodName(app.slug);
      const res = await authFetch("/api/pods", {
        method: "POST",
        body: JSON.stringify({
          executorId: selectedNode.id,
          podName,
          gpuCount,
          sshKeyIds: [],
          enableJupyter: false,
          templateSlug: app.slug,
          templateName: app.name,
          customPorts: appPorts.length > 0 ? appPorts : undefined,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        pod?: { $id?: string };
        appAuthToken?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to deploy app");
      }

      if (data.appAuthToken && data.pod?.$id) {
        try {
          window.sessionStorage.setItem(
            `voltgpu:app-auth:${data.pod.$id}`,
            data.appAuthToken
          );
        } catch {
          // ignore storage quota errors
        }
      }

      toast.success(`${app.name} is deploying! Redirecting to your app URL...`);
      await refreshProfile();
      router.push(data.pod?.$id ? `/pods/${data.pod.$id}` : "/my-apps");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Deployment failed");
      setLaunching(false);
    }
  }

  return (
    <AppShell
      breadcrumbs={[
        { label: "Console", href: "/console" },
        { label: "Apps", href: "/apps" },
        { label: "Deploy Apps", href: "/apps" },
        { label: app.name },
      ]}
    >
      <div className="space-y-6">
        {/* Back link */}
        <div>
          <Link
            href="/apps"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Deploy Apps
          </Link>
        </div>

        {/* App Header Card */}
        <Card className="p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <AppIcon className="h-6 w-6" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  Deploy {app.name}
                </h1>
                <Badge variant="cyan">No SSH Required</Badge>
              </div>
              <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
                {app.description}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {minVramGb > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                    <Cpu className="h-3 w-3 text-emerald-400" />
                    ≥ {minVramGb} GB VRAM
                  </span>
                )}
                {webPorts.map((port) => (
                  <span
                    key={port}
                    className="inline-flex items-center gap-1 rounded-md border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300"
                  >
                    Web URL :{port}
                    {PORT_HINTS[port] ? ` (${PORT_HINTS[port]})` : ""}
                  </span>
                ))}
                {isAiToolkit && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                    <KeyRound className="h-3 w-3" />
                    Auto-generated login password
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="inline-flex items-center self-start lg:self-center rounded-lg border border-zinc-800/90 bg-zinc-900/80 shadow-xs overflow-hidden shrink-0">
            {generatedAt && (
              <>
                <div className="flex items-center gap-2 px-3 py-2 text-xs text-zinc-400">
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
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800/80 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-emerald-400 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </Card>

        {gpuError && (
          <Card className="border-amber-500/40 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>{gpuError}</span>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              Retry
            </Button>
          </Card>
        )}

        {/* Main 2-Column Layout: GPU Selection + Sticky Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Compatible GPUs */}
          <div className="lg:col-span-8 space-y-4">
            <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-semibold text-white">
                  Choose your preferred GPU
                </span>
                <Badge variant="emerald">
                  {filteredNodes.length}{" "}
                  {filteredNodes.length === 1 ? "node" : "nodes"}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={gpuModelFilter}
                  onChange={(e) => setGpuModelFilter(e.target.value)}
                  aria-label="Filter compatible GPUs by model"
                  className="h-8 text-xs w-36"
                >
                  <option value="ALL">All GPUs</option>
                  {uniqueModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
                <Select
                  value={String(gpuCountFilter)}
                  onChange={(e) => {
                    const nextCount = Number(e.target.value);
                    setGpuCountFilter(nextCount);
                    if (nextCount > 0 && selectedEntry) {
                      const max = Math.max(
                        selectedEntry.minCount,
                        selectedEntry.node.availableGpuCount || 1
                      );
                      if (
                        nextCount >= selectedEntry.minCount &&
                        nextCount <= max
                      ) {
                        setGpuCount(nextCount);
                      }
                    }
                  }}
                  aria-label="Filter compatible GPUs by count"
                  className="h-8 text-xs w-36"
                >
                  <option value="0">Any GPU Count</option>
                  {uniqueCounts.map((cnt) => (
                    <option key={cnt} value={cnt}>
                      {cnt}x {cnt === 1 ? "GPU" : "GPUs"}
                    </option>
                  ))}
                </Select>
                <Select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as GpuSortBy)}
                  aria-label="Sort compatible GPUs"
                  className="h-8 text-xs w-44"
                >
                  <option value="recommended">Recommended First</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="vram_desc">VRAM: High to Low</option>
                  <option value="rel_desc">Reliability: Highest</option>
                </Select>
              </div>
            </Card>

            {filteredNodes.length === 0 ? (
              <Card className="p-10 text-center space-y-3">
                <Cpu className="h-8 w-8 text-zinc-600 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-white">
                    No compatible GPUs available right now
                  </p>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    {app.name} requires at least {minVramGb} GB VRAM. Try
                    clearing the GPU filter or refreshing live inventory.
                  </p>
                </div>
                <div className="flex justify-center gap-2">
                  {(gpuModelFilter !== "ALL" || gpuCountFilter > 0) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setGpuModelFilter("ALL");
                        setGpuCountFilter(0);
                      }}
                    >
                      Reset Filters
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleRefresh()}
                    disabled={refreshing}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                    />
                    Refresh
                  </Button>
                </div>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredNodes.map(
                  ({ node, effectiveCount, recommended }) => {
                    const restricted = isRestrictedGpuModel(node.gpuModel);
                    const isApproved =
                      restricted && approvedGpuNodeIdSet.has(node.id);
                    const isPending =
                      restricted &&
                      !isApproved &&
                      pendingGpuNodeIdSet.has(node.id);
                    const requiresRequest = restricted && !isApproved;

                    const isSelected = selectedNodeId === node.id;
                    const displayCount = isSelected
                      ? gpuCount
                      : effectiveCount;
                    const totalHr = node.retailPricePerGpuHr * displayCount;
                    const totalVram = node.vramPerGpuGb * displayCount;

                    return (
                      <div
                        key={node.id}
                        onClick={() => {
                          if (requiresRequest || launching) return;
                          setSelectedNodeId(node.id);
                          setGpuCount(effectiveCount);
                        }}
                      className={`rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                        requiresRequest
                          ? "border-zinc-800/80 bg-zinc-900/30 opacity-85"
                          : isSelected
                            ? "border-emerald-500/70 bg-emerald-500/10 ring-1 ring-emerald-500/30 cursor-pointer"
                            : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/70 cursor-pointer"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              isSelected
                                ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                                : "border-zinc-700 bg-zinc-950"
                            }`}
                          >
                            {isSelected && <Check className="h-2.5 w-2.5" />}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-xs font-bold text-emerald-300">
                                {displayCount}x
                              </span>
                              <span className="text-sm font-semibold text-white truncate">
                                {node.gpuModel}
                              </span>
                              {recommended && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                                  <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
                                  Recommended
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-1 flex items-center gap-1">
                              <Globe className="h-3 w-3 shrink-0" />
                              {node.city
                                ? `${node.city}, ${node.country}`
                                : node.country}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                            {formatUsd(totalHr)}
                          </div>
                          <div className="text-[10px] text-zinc-500">/hr</div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80 text-[11px] text-zinc-400 font-mono">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-zinc-200">
                            {totalVram} GB VRAM
                          </span>
                          <span>•</span>
                          <span>{node.ramGb} GB RAM</span>
                          <span>•</span>
                          <span>{Math.round(node.diskFreeGb)} GB NVMe</span>
                        </div>
                        {requiresRequest ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 px-2.5 text-[11px] border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRequestNode(node);
                            }}
                          >
                            {isPending ? (
                              <>
                                <Clock className="h-3 w-3" />
                                Requested
                              </>
                            ) : (
                              <>
                                <Lock className="h-3 w-3" />
                                Request Access
                              </>
                            )}
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400/90 font-sans text-[11px]">
                            <ShieldCheck className="h-3 w-3" />
                            Instant
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Multi-GPU Count Selector (when selected host supports scaling) */}
            {selectedNode && gpuCountOptions.length > 1 && (
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-zinc-300">
                  <span className="font-semibold text-white">GPU Count</span>{" "}
                  <span className="text-zinc-500">
                    (this host supports multiple GPUs)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {gpuCountOptions.map((cnt) => {
                    const active = gpuCount === cnt;
                    return (
                      <button
                        key={cnt}
                        type="button"
                        disabled={launching}
                        onClick={() => setGpuCount(cnt)}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                          active
                            ? "border-emerald-500/70 bg-emerald-500/15 text-emerald-300 font-semibold"
                            : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        {cnt}x • {cnt * selectedNode.vramPerGpuGb} GB •{" "}
                        {formatUsd(selectedNode.retailPricePerGpuHr * cnt)}/hr
                      </button>
                    );
                  })}
                </div>
              </Card>
            )}
          </div>

          {/* Right: Sticky Summary & Launch Card */}
          <div className="lg:col-span-4 lg:sticky lg:top-20">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                <h2 className="text-sm font-semibold text-white">
                  Deployment Summary
                </h2>
                <Badge variant="emerald">Instant URL</Badge>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">App</span>
                  <span className="font-medium text-white text-right truncate">
                    {app.name}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-400">Selected GPU</span>
                  <span className="font-mono font-semibold text-white text-right">
                    {selectedNode
                      ? `${gpuCount}x ${selectedNode.gpuModel}`
                      : "None selected"}
                  </span>
                </div>

                {selectedNode && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Total VRAM</span>
                      <span className="font-mono text-zinc-200">
                        {selectedNode.vramPerGpuGb * gpuCount} GB
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Location</span>
                      <span className="text-zinc-200">
                        {selectedNode.city
                          ? `${selectedNode.city}, ${selectedNode.country}`
                          : selectedNode.country}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Cost Breakdown */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Hourly Rate</span>
                  <span className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                    {selectedNode ? `${formatUsd(retailHr)}/hr` : "—"}
                  </span>
                </div>
                {selectedNode && (
                  <>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Est. 24h Cost</span>
                      <span className="font-mono text-zinc-300 tabular-nums">
                        {formatUsd(retailDay)}/day
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">
                        30-min launch buffer
                      </span>
                      <span className="font-mono text-zinc-300 tabular-nums">
                        {formatMicroUsd(minBufferMicro)}
                      </span>
                    </div>
                  </>
                )}

                {user && (
                  <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400 inline-flex items-center gap-1">
                        <Wallet className="h-3.5 w-3.5 text-zinc-500" />
                        Wallet Balance
                      </span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          !selectedNode || hasEnoughCredits
                            ? "text-emerald-400"
                            : "text-red-400"
                        }`}
                      >
                        {formatMicroUsd(user.balanceMicroUsd)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Active Pod Quota</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          isAtPodQuota ? "text-amber-400" : "text-zinc-200"
                        }`}
                      >
                        {user.activePodCount} / {maxConcurrentPods}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {user && isAtPodQuota && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Concurrent pod limit reached ({user.activePodCount} /{" "}
                  {maxConcurrentPods}).{" "}
                  <Link
                    href="/my-apps"
                    className="underline font-medium text-amber-100 hover:text-white"
                  >
                    Stop an active app
                  </Link>{" "}
                  or{" "}
                  <Link
                    href="/tickets?new=1&category=quota_increase"
                    className="underline font-medium text-amber-100 hover:text-white"
                  >
                    request more quota
                  </Link>
                  .
                </div>
              )}

              {/* Primary CTA */}
              <div className="space-y-2.5">
                {user && isAtPodQuota ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    onClick={() => router.push("/my-apps")}
                  >
                    Manage Active Apps
                  </Button>
                ) : user && selectedNode && !hasEnoughCredits ? (
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() =>
                      openTopUpModal({
                        minRecommendedMicroUsd: shortfallMicro,
                        reason: `Add at least ${formatMicroUsd(shortfallMicro)} (30-min launch buffer) to deploy ${app.name} on ${gpuCount}x ${selectedNode.gpuModel}.`,
                      })
                    }
                  >
                    <Wallet className="h-4 w-4" />
                    Top Up Credits
                  </Button>
                ) : (
                  <Button
                    type="button"
                    className="w-full"
                    disabled={!selectedNode || launching}
                    onClick={() => void handleDeploy()}
                  >
                    {launching ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Deploying {app.name.split(" ")[0]}...
                      </>
                    ) : !user ? (
                      <>
                        <Rocket className="h-4 w-4" />
                        Sign in to Deploy
                      </>
                    ) : (
                      <>
                        <Rocket className="h-4 w-4" />
                        Deploy {app.name.split(" ")[0]}
                      </>
                    )}
                  </Button>
                )}

                <p className="text-[11px] text-zinc-500 text-center leading-relaxed">
                  No SSH keys needed. After launch, you&apos;ll be redirected to
                  your live App Access URL.
                </p>
              </div>
            </Card>
          </div>
        </div>
      </div>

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
