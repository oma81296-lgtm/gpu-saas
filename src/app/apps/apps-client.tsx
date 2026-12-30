"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Cpu,
  Globe,
  KeyRound,
  Palette,
  RefreshCw,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { PublicCuratedTemplateDoc } from "@/lib/public-docs";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import { formatUsd } from "@/lib/brand";
import { isRestrictedGpuModel } from "@/lib/gpu-access";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { AppsGridSkeleton } from "./apps-skeleton";

const STALE_THRESHOLD_MS = 3 * 60_000;

const PORT_HINTS: Record<number, string> = {
  8000: "API",
  8188: "ComfyUI",
  8675: "AI Toolkit",
  11434: "Ollama",
  7860: "Web UI",
  3000: "Web App",
  8080: "Web UI",
};

function parseWebPorts(raw: string | null | undefined): number[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((p) => parseInt(p.trim(), 10))
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535 && n !== 22)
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

function getCompatibleStats(
  nodes: PublicMarketplaceGpuNode[],
  minVramGb: number,
  approvedIds: Set<string>
): {
  compatibleCount: number;
  instantCount: number;
  startingPriceHr: number | null;
} {
  let compatibleCount = 0;
  let instantCount = 0;
  let minPrice: number | null = null;

  for (const node of nodes) {
    const minRentable = Math.max(1, node.minRentableGpuCount || 1);
    const maxRentable = Math.max(minRentable, node.availableGpuCount || 1);
    const needed =
      minVramGb > 0
        ? Math.max(
            minRentable,
            Math.ceil(minVramGb / Math.max(1, node.vramPerGpuGb))
          )
        : minRentable;

    if (needed > maxRentable) continue;

    compatibleCount += 1;
    const restricted = isRestrictedGpuModel(node.gpuModel);
    if (!restricted || approvedIds.has(node.id)) {
      instantCount += 1;
    }

    const totalHr = node.retailPricePerGpuHr * needed;
    if (minPrice === null || totalHr < minPrice) {
      minPrice = totalHr;
    }
  }

  return { compatibleCount, instantCount, startingPriceHr: minPrice };
}

export interface AppsClientProps {
  initialApps: PublicCuratedTemplateDoc[];
  initialNodes: PublicMarketplaceGpuNode[];
  initialGeneratedAt: string | null;
  initialAppsError: string | null;
  initialGpuError: string | null;
}

export function AppsClient({
  initialApps,
  initialNodes,
  initialGeneratedAt,
  initialAppsError,
  initialGpuError,
}: AppsClientProps) {
  const { user, refreshProfile } = useAuth();

  const [apps, setApps] = useState<PublicCuratedTemplateDoc[]>(initialApps);
  const [nodes, setNodes] = useState<PublicMarketplaceGpuNode[]>(initialNodes);
  const [generatedAt, setGeneratedAt] = useState<string | null>(
    initialGeneratedAt
  );
  const [appsError, setAppsError] = useState<string | null>(initialAppsError);
  const [gpuError, setGpuError] = useState<string | null>(initialGpuError);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const abortRef = useRef<AbortController | null>(null);

  const approvedGpuNodeIdSet = useMemo(
    () => new Set(user?.approvedGpuNodeIds || []),
    [user?.approvedGpuNodeIds]
  );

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
      const [tplRes, gpuRes] = await Promise.allSettled([
        fetch("/api/templates", { signal: controller.signal }),
        fetch("/api/gpus?refresh=1", { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;

      if (tplRes.status === "fulfilled") {
        const data = (await tplRes.value.json().catch(() => ({}))) as {
          templates?: PublicCuratedTemplateDoc[];
          error?: string;
        };
        if (tplRes.value.ok) {
          setApps(
            (data.templates || []).filter((t) => t.category === "ai_app")
          );
          setAppsError(null);
        } else {
          setAppsError(data.error || "Failed to refresh AI apps.");
        }
      }

      if (gpuRes.status === "fulfilled") {
        const data = (await gpuRes.value.json().catch(() => ({}))) as {
          nodes?: PublicMarketplaceGpuNode[];
          generatedAt?: string;
          error?: string;
        };
        if (gpuRes.value.ok) {
          setNodes(data.nodes || []);
          setGeneratedAt(data.generatedAt || null);
          setNowMs(Date.now());
          setGpuError(null);
        } else {
          setGpuError(data.error || "Failed to refresh GPU inventory.");
        }
      }

      void refreshProfile();
    } finally {
      if (abortRef.current === controller) {
        setRefreshing(false);
      }
    }
  }, [refreshProfile]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter((app) =>
      `${app.name} ${app.description} ${app.slug} ${app.default_ports || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [apps, search]);

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Deploy Apps
              </h1>
              <Badge variant="emerald">
                <Sparkles className="h-3 w-3" />
                {apps.length} {apps.length === 1 ? "app" : "apps"}
              </Badge>
            </div>
            <p className="text-sm text-zinc-400 mt-1">
              Pick an AI app, choose your preferred GPU, and get an instant web
              access URL — no SSH setup required.
            </p>
          </div>

          <div className="inline-flex items-center self-start sm:self-auto rounded-lg border border-zinc-800/90 bg-zinc-900/80 shadow-xs overflow-hidden">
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
        </div>

        {/* Search & Quick Steps Strip */}
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-md">
            <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-2.5" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search apps (ComfyUI, vLLM, Ollama, AI Toolkit...)"
              aria-label="Search deployable AI apps"
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/70 px-2.5 py-1">
              <span className="text-emerald-400 font-semibold">1.</span> Pick
              App
            </span>
            <span className="text-zinc-600">→</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/70 px-2.5 py-1">
              <span className="text-emerald-400 font-semibold">2.</span> Pick
              GPU
            </span>
            <span className="text-zinc-600">→</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/70 px-2.5 py-1">
              <span className="text-emerald-400 font-semibold">3.</span> Open
              App URL
            </span>
          </div>
        </Card>

        {/* Error Banners */}
        {(appsError || gpuError) && (
          <Card className="border-amber-500/40 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3 text-xs text-amber-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>{appsError || gpuError}</span>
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

        {/* Apps Grid */}
        {refreshing && apps.length === 0 ? (
          <AppsGridSkeleton />
        ) : filteredApps.length === 0 ? (
          <Card className="p-12 text-center space-y-2">
            <Sparkles className="h-8 w-8 text-zinc-600 mx-auto" />
            <p className="text-sm font-medium text-white">
              {apps.length === 0
                ? "No AI apps are currently available"
                : "No apps match your search"}
            </p>
            {search.trim() && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSearch("")}
              >
                Clear search
              </Button>
            )}
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredApps.map((app) => {
              const Icon = getAppIcon(app.slug);
              const webPorts = parseWebPorts(app.default_ports);
              const stats = getCompatibleStats(
                nodes,
                app.min_vram_gb || 0,
                approvedGpuNodeIdSet
              );
              const isAiToolkit =
                app.slug.toLowerCase().includes("aitoolkit") ||
                (app.docker_image || "").toLowerCase().includes("aitoolkit");

              return (
                <Card
                  key={app.$id}
                  className="p-5 flex flex-col justify-between gap-5 hover:border-emerald-500/50 transition-colors"
                >
                  <div className="space-y-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-base font-semibold text-white truncate">
                            {app.name}
                          </h2>
                          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5">
                            <Globe className="h-3 w-3 text-cyan-400" />
                            <span>Instant Web Access</span>
                          </div>
                        </div>
                      </div>
                      <Badge variant="cyan" className="shrink-0">
                        1-Click
                      </Badge>
                    </div>

                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {app.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {app.min_vram_gb > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                          <Cpu className="h-3 w-3 text-emerald-400" />≥{" "}
                          {app.min_vram_gb} GB VRAM
                        </span>
                      )}
                      {webPorts.map((port) => (
                        <span
                          key={port}
                          className="rounded-md border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 font-mono text-[11px] text-zinc-400"
                        >
                          :{port}
                          {PORT_HINTS[port] ? ` ${PORT_HINTS[port]}` : ""}
                        </span>
                      ))}
                      {isAiToolkit && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                          <KeyRound className="h-3 w-3" />
                          Auto Password
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-zinc-800/80 flex items-center justify-between gap-3">
                    <div>
                      {stats.startingPriceHr !== null ? (
                        <>
                          <div className="text-xs text-zinc-500">
                            Starting from
                          </div>
                          <div className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                            {formatUsd(stats.startingPriceHr)}
                            <span className="text-xs font-normal text-zinc-500">
                              /hr
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-400 flex items-center gap-1 mt-0.5">
                            <ShieldCheck className="h-3 w-3 text-emerald-400" />
                            {stats.compatibleCount}{" "}
                            {stats.compatibleCount === 1
                              ? "GPU ready"
                              : "GPUs ready"}
                          </div>
                        </>
                      ) : (
                        <div className="text-xs text-zinc-500">
                          No compatible GPUs in stock
                        </div>
                      )}
                    </div>

                    {stats.compatibleCount > 0 ? (
                      <Link href={`/apps/${app.slug}`}>
                        <Button size="sm">
                          <Rocket className="h-3.5 w-3.5" />
                          Deploy App
                        </Button>
                      </Link>
                    ) : (
                      <Button size="sm" disabled>
                        <Rocket className="h-3.5 w-3.5" />
                        Deploy App
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
