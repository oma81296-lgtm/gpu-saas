"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Download,
  Flame,
  RefreshCw,
  Search,
  WifiOff,
  X,
} from "lucide-react";
import { formatMicroUsd } from "@/lib/brand";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

interface LivePodTelemetry {
  gpuUtilPercent: number | null;
  billingPaused: boolean;
  nodeOffline: boolean;
}

interface UsagePodRow extends LivePodTelemetry {
  id: string;
  name: string;
  gpuModel: string;
  gpuCount: number;
  templateName: string;
  status: string;
  startedAt: string;
  stoppedAt: string | null;
  durationHours: number;
  gpuHours: number;
  retailRateHrMicroUsd: number;
  totalBilledMicroUsd: number;
  stopReason: string | null;
}

interface UsageDailyPoint {
  date: string;
  retailMicroUsd: number;
  gpuHours: number;
  podsCount: number;
}

interface UsagePayload {
  window: { days: number; since: string; until: string };
  liveTelemetryIncluded?: boolean;
  truncated?: boolean;
  summary: {
    totalRetailMicroUsd: number;
    gpuHours: number;
    verifiedGpuHours: number | null;
    totalRentals: number;
    faultCloses: number;
    activeBurnRateHrMicroUsd: number;
  };
  daily: UsageDailyPoint[];
  byGpuModel: Array<{
    gpuModel: string;
    rentals: number;
    gpuHours: number;
    retailMicroUsd: number;
  }>;
  pods: UsagePodRow[];
}

type StatusFilter = "all" | "running" | "stopped" | "faults";
type SortBy = "startedAt" | "totalBilledMicroUsd" | "gpuHours";

const PODS_PAGE_SIZE = 15;

const STOP_REASON_LABELS: Record<string, string> = {
  user_terminated: "User terminated",
  out_of_credits: "Out of credits",
  provider_fault: "Provider fault",
  unknown: "Ended unexpectedly",
};

function formatStopReason(reason: string | null): string | null {
  if (!reason) return null;
  return STOP_REASON_LABELS[reason] || reason.replace(/_/g, " ");
}

function escapeCsvCell(
  value: string | number | null | undefined,
  neutralizeFormula = false
): string {
  let str = value == null ? "" : String(value);
  if (neutralizeFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export default function UsagePage() {
  const { user, loading: authLoading, authFetch } = useAuth();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<UsagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Chart inspection state (supports hover, keyboard focus, and tap/click)
  const [inspectedDay, setInspectedDay] = useState<UsageDailyPoint | null>(null);

  // Table filter / sort / pagination state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [gpuFilter, setGpuFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortBy>("startedAt");
  const [page, setPage] = useState(1);

  // Request cancellation + live telemetry cache across window switches
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const hasLiveTelemetryRef = useRef(false);
  const liveTelemetryCacheRef = useRef<Map<string, LivePodTelemetry>>(new Map());

  const loadUsage = useCallback(
    async (windowDays: number, options?: { forceLive?: boolean }) => {
      if (!user) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqSeq = ++requestSeqRef.current;

      const includeLive = options?.forceLive || !hasLiveTelemetryRef.current;

      try {
        const params = new URLSearchParams({
          days: String(windowDays),
          includeLive: includeLive ? "1" : "0",
        });
        const res = await authFetch(`/api/usage?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = (await res.json()) as UsagePayload & { error?: string };
        if (!res.ok) throw new Error(json.error || "Failed to load usage");

        // Ignore stale responses if a newer request has already started
        if (reqSeq !== requestSeqRef.current) return;

        let nextPayload = json;

        if (includeLive) {
          hasLiveTelemetryRef.current = true;
          const cache = new Map<string, LivePodTelemetry>();
          for (const pod of json.pods) {
            if (
              pod.gpuUtilPercent !== null ||
              pod.billingPaused ||
              pod.nodeOffline
            ) {
              cache.set(pod.id, {
                gpuUtilPercent: pod.gpuUtilPercent,
                billingPaused: pod.billingPaused,
                nodeOffline: pod.nodeOffline,
              });
            }
          }
          liveTelemetryCacheRef.current = cache;
        } else if (liveTelemetryCacheRef.current.size > 0) {
          const cache = liveTelemetryCacheRef.current;
          let recomputedBurnRate = 0;
          const mergedPods = json.pods.map((pod) => {
            const cached = cache.get(pod.id);
            const merged = cached ? { ...pod, ...cached } : pod;
            if (merged.status === "running" && !merged.billingPaused) {
              recomputedBurnRate += merged.retailRateHrMicroUsd;
            }
            return merged;
          });
          nextPayload = {
            ...json,
            summary: {
              ...json.summary,
              activeBurnRateHrMicroUsd: recomputedBurnRate,
            },
            pods: mergedPods,
          };
        }

        setData(nextPayload);
        setInspectedDay(null);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (reqSeq !== requestSeqRef.current) return;
        toast.error(err instanceof Error ? err.message : "Failed to load usage");
      } finally {
        if (reqSeq === requestSeqRef.current) {
          setLoading(false);
          setSyncing(false);
        }
      }
    },
    [user, authFetch]
  );

  useEffect(() => {
    if (!authLoading && user) {
      void loadUsage(days);
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [authLoading, user, days, loadUsage]);

  const handleSelectDays = useCallback(
    (nextDays: 7 | 30 | 90) => {
      if (nextDays === days) return;
      setLoading(true);
      setPage(1);
      setDays(nextDays);
    },
    [days]
  );

  const handleSync = useCallback(() => {
    if (!user) return;
    setSyncing(true);
    void loadUsage(days, { forceLive: true });
  }, [user, days, loadUsage]);

  const maxDailySpend = useMemo(() => {
    if (!data || data.daily.length === 0) return 0;
    return Math.max(0, ...data.daily.map((d) => d.retailMicroUsd));
  }, [data]);

  const filteredPods = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = data.pods.filter((p) => {
      if (gpuFilter && p.gpuModel !== gpuFilter) return false;
      if (statusFilter === "running" && p.status !== "running" && p.status !== "starting") {
        return false;
      }
      if (statusFilter === "stopped" && p.status !== "stopped" && p.status !== "stopping") {
        return false;
      }
      if (statusFilter === "faults" && p.status !== "fault_closed" && p.status !== "failed") {
        return false;
      }
      if (q) {
        const hay = `${p.name} ${p.gpuModel} ${p.templateName} ${p.stopReason || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "totalBilledMicroUsd") {
        return b.totalBilledMicroUsd - a.totalBilledMicroUsd;
      }
      if (sortBy === "gpuHours") {
        return b.gpuHours - a.gpuHours;
      }
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
    });
  }, [data, searchQuery, statusFilter, gpuFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredPods.length / PODS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedPods = useMemo(() => {
    const start = (safePage - 1) * PODS_PAGE_SIZE;
    return filteredPods.slice(start, start + PODS_PAGE_SIZE);
  }, [filteredPods, safePage]);

  function exportCsv() {
    if (!data) return;
    const headers = [
      "Pod Name",
      "Template",
      "GPU Model",
      "GPU Count",
      "Status",
      "Started At",
      "Stopped At",
      "Duration (hrs)",
      "GPU Hours",
      "Retail Rate ($/hr)",
      "Window Billed ($)",
      "Stop Reason",
    ];
    const rows = data.pods.map((p) => [
      escapeCsvCell(p.name, true),
      escapeCsvCell(p.templateName, true),
      escapeCsvCell(p.gpuModel, true),
      escapeCsvCell(p.gpuCount),
      escapeCsvCell(p.status),
      escapeCsvCell(p.startedAt),
      escapeCsvCell(p.stoppedAt || ""),
      escapeCsvCell(p.durationHours),
      escapeCsvCell(p.gpuHours),
      escapeCsvCell((p.retailRateHrMicroUsd / 1_000_000).toFixed(4)),
      escapeCsvCell((p.totalBilledMicroUsd / 1_000_000).toFixed(4)),
      escapeCsvCell(p.stopReason || "", true),
    ]);
    const csv = [headers.map((h) => escapeCsvCell(h)), ...rows]
      .map((r) => r.join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `voltgpu-usage-${data.window.since}-to-${data.window.until}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const isBusy = loading || syncing;
  const activeFiltersCount =
    (searchQuery.trim() ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (gpuFilter ? 1 : 0);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Pod Usage
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              GPU-hours, per-pod billing history, daily spend, and live GPU utilization.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
              {([7, 30, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleSelectDays(d)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    days === d
                      ? "bg-zinc-800 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={isBusy || !user}
              onClick={handleSync}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`} />
              Sync
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!data || data.pods.length === 0}
              onClick={exportCsv}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        </div>

        {!authLoading && !user ? (
          <Card className="p-10 text-center space-y-3">
            <p className="text-sm text-zinc-400">
              Sign in to view your GPU-hours and pod usage analytics.
            </p>
            <Link href="/login">
              <Button size="sm">Sign in</Button>
            </Link>
          </Card>
        ) : loading && !data ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Card key={i} className="p-5 space-y-2">
                  <Skeleton className="h-3 w-28 bg-zinc-800/80" />
                  <Skeleton className="h-7 w-24 bg-zinc-800/80" />
                  <Skeleton className="h-3 w-32 bg-zinc-800/80" />
                </Card>
              ))}
            </div>
            <Card className="p-5 space-y-3">
              <Skeleton className="h-4 w-44 bg-zinc-800/80" />
              <Skeleton className="h-40 w-full bg-zinc-800/80" />
            </Card>
            <Card className="p-5 space-y-3">
              <Skeleton className="h-4 w-40 bg-zinc-800/80" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full bg-zinc-800/80" />
              ))}
            </Card>
          </div>
        ) : data ? (
          <>
            {data.truncated && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  Usage history for this window exceeded the query cap and may be partially truncated. Try a shorter time window for full detail.
                </span>
              </div>
            )}

            {/* KPI Summary Cards */}
            <div
              className={`grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 transition-opacity ${
                loading ? "opacity-60" : "opacity-100"
              }`}
            >
              <Card className="p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-zinc-400">
                    Total Spend ({days}d)
                  </div>
                  <div className="text-2xl font-mono font-bold text-white mt-1 tabular-nums">
                    {formatMicroUsd(data.summary.totalRetailMicroUsd)}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    {data.window.since} → {data.window.until}
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                  <BarChart3 className="h-5 w-5" />
                </div>
              </Card>

              <Card className="p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-zinc-400">
                    GPU-Hours ({days}d)
                  </div>
                  <div className="text-2xl font-mono font-bold text-emerald-400 mt-1 tabular-nums">
                    {data.summary.gpuHours.toFixed(2)}h
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    {data.summary.verifiedGpuHours !== null
                      ? "Verified via live telemetry"
                      : "Calculated from pod runtime"}
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                  <Clock className="h-5 w-5" />
                </div>
              </Card>

              <Card className="p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-zinc-400">
                    Pod Rentals ({days}d)
                  </div>
                  <div className="text-2xl font-mono font-bold text-white mt-1 tabular-nums">
                    {data.summary.totalRentals}
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    {data.summary.faultCloses > 0 ? (
                      <span className="text-red-400">
                        {data.summary.faultCloses} provider fault close(s)
                      </span>
                    ) : (
                      "0 provider faults"
                    )}
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
                  <Cpu className="h-5 w-5" />
                </div>
              </Card>

              <Card className="p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-zinc-400">Active Burn Rate</div>
                  <div className="text-2xl font-mono font-bold text-white mt-1 tabular-nums">
                    {formatMicroUsd(data.summary.activeBurnRateHrMicroUsd)}
                    <span className="text-xs font-normal text-zinc-500">/hr</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-1">
                    Billed per second on running pods
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                  <Flame className="h-5 w-5" />
                </div>
              </Card>
            </div>

            {/* Daily Compute Spend Chart (Full Width) */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-sm font-semibold text-white">
                  Daily Compute Spend ({days}d)
                </h2>
                <div className="text-xs font-mono text-zinc-400">
                  {inspectedDay ? (
                    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-zinc-200">
                      <span className="font-semibold text-white">
                        {inspectedDay.date}
                      </span>
                      <span className="text-emerald-400">
                        {formatMicroUsd(inspectedDay.retailMicroUsd)}
                      </span>
                      <span>• {inspectedDay.gpuHours.toFixed(2)} GPU-h</span>
                      <span>
                        • {inspectedDay.podsCount}{" "}
                        {inspectedDay.podsCount === 1 ? "pod" : "pods"}
                      </span>
                    </span>
                  ) : (
                    <span className="text-zinc-500">
                      Peak day: {formatMicroUsd(maxDailySpend)}
                    </span>
                  )}
                </div>
              </div>

              <div
                className={`flex h-48 items-end pt-2 ${
                  days >= 90 ? "gap-px" : "gap-1"
                }`}
                onMouseLeave={() => setInspectedDay(null)}
                role="list"
                aria-label={`Daily compute spend over the last ${days} days`}
              >
                {data.daily.map((day) => {
                  const pct =
                    day.retailMicroUsd > 0 && maxDailySpend > 0
                      ? Math.max(
                          6,
                          Math.round((day.retailMicroUsd / maxDailySpend) * 100)
                        )
                      : 2;
                  const isSelected = inspectedDay?.date === day.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      role="listitem"
                      onMouseEnter={() => setInspectedDay(day)}
                      onFocus={() => setInspectedDay(day)}
                      onClick={() =>
                        setInspectedDay((prev) =>
                          prev?.date === day.date ? null : day
                        )
                      }
                      aria-label={`${day.date}: ${formatMicroUsd(
                        day.retailMicroUsd
                      )}, ${day.gpuHours.toFixed(2)} GPU-hours, ${
                        day.podsCount
                      } active pods`}
                      className="group relative flex-1 h-full flex items-end focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400 rounded-t-sm cursor-pointer"
                    >
                      <div
                        style={{ height: `${pct}%` }}
                        className={`w-full rounded-t-sm transition-colors ${
                          day.retailMicroUsd > 0
                            ? isSelected
                              ? "bg-emerald-400"
                              : "bg-emerald-500/75 group-hover:bg-emerald-400"
                            : isSelected
                              ? "bg-zinc-600"
                              : "bg-zinc-800/70 group-hover:bg-zinc-700"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                <span>{data.window.since}</span>
                <span className="hidden sm:inline text-zinc-600">
                  Hover, tap, or focus a bar to inspect daily details
                </span>
                <span>{data.window.until}</span>
              </div>
            </Card>

            {/* Per-Pod Usage Table */}
            <Card className="overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-800 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Per-Pod Usage History
                  </h2>
                  <span className="text-xs text-zinc-500">
                    {filteredPods.length === data.pods.length
                      ? `${data.pods.length} pod(s)`
                      : `${filteredPods.length} of ${data.pods.length} pod(s)`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px] sm:w-52 sm:flex-initial">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Search pods, GPU, template..."
                      className="h-8 pl-8 pr-7 text-xs"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setPage(1);
                        }}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex rounded-lg border border-zinc-800 bg-zinc-950/80 p-0.5">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "running", label: "Running" },
                        { id: "stopped", label: "Stopped" },
                        { id: "faults", label: "Faults" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setStatusFilter(opt.id);
                          setPage(1);
                        }}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          statusFilter === opt.id
                            ? "bg-zinc-800 text-white"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/80 px-2 h-8 text-xs text-zinc-400">
                    <ArrowUpDown className="h-3 w-3 shrink-0" />
                    <select
                      value={sortBy}
                      onChange={(e) => {
                        setSortBy(e.target.value as SortBy);
                        setPage(1);
                      }}
                      aria-label="Sort pods"
                      className="bg-transparent text-xs text-zinc-200 focus:outline-none cursor-pointer"
                    >
                      <option value="startedAt" className="bg-zinc-900">
                        Newest
                      </option>
                      <option value="totalBilledMicroUsd" className="bg-zinc-900">
                        Highest Spend
                      </option>
                      <option value="gpuHours" className="bg-zinc-900">
                        Most GPU-Hours
                      </option>
                    </select>
                  </div>

                  {activeFiltersCount > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs text-zinc-400"
                      onClick={() => {
                        setSearchQuery("");
                        setStatusFilter("all");
                        setGpuFilter(null);
                        setPage(1);
                      }}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>

              {/* Breakdown by GPU Model Filter Bar */}
              {data.byGpuModel.length > 0 && (
                <div className="px-4 py-2.5 border-b border-zinc-800 bg-zinc-950/40 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-zinc-400 mr-1">
                    GPU Model:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setGpuFilter(null);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                      gpuFilter === null
                        ? "border-emerald-500/60 bg-emerald-500/10 text-white"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    <span className="font-medium">All GPUs</span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      ({data.pods.length})
                    </span>
                  </button>
                  {data.byGpuModel.map((m) => {
                    const active = gpuFilter === m.gpuModel;
                    return (
                      <button
                        key={m.gpuModel}
                        type="button"
                        onClick={() => {
                          setGpuFilter((prev) =>
                            prev === m.gpuModel ? null : m.gpuModel
                          );
                          setPage(1);
                        }}
                        className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                          active
                            ? "border-emerald-500/60 bg-emerald-500/10 text-white"
                            : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <span className="font-medium">{m.gpuModel}</span>
                        <span className="font-mono text-[11px] text-emerald-400">
                          {formatMicroUsd(m.retailMicroUsd)}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {m.gpuHours.toFixed(1)}h · {m.rentals}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Pod</th>
                      <th className="px-4 py-3 font-medium">GPU</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Live GPU Util</th>
                      <th className="px-4 py-3 font-medium text-right">GPU-Hours</th>
                      <th className="px-4 py-3 font-medium text-right">Rate/hr</th>
                      <th className="px-4 py-3 font-medium text-right">
                        Window Billed
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {paginatedPods.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-8 text-center text-zinc-500"
                        >
                          {data.pods.length === 0
                            ? `No pod usage in the last ${days} days.`
                            : "No pods match the current filters."}
                        </td>
                      </tr>
                    ) : (
                      paginatedPods.map((p) => {
                        const stopReasonLabel = formatStopReason(p.stopReason);
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/50">
                            <td className="px-4 py-3">
                              <Link
                                href={`/pods/${p.id}`}
                                className="font-medium text-white hover:text-emerald-400 hover:underline transition-colors"
                              >
                                {p.name}
                              </Link>
                              <div className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-x-1.5">
                                <span>{new Date(p.startedAt).toLocaleString()}</span>
                                {p.templateName && (
                                  <>
                                    <span>•</span>
                                    <span className="truncate max-w-[200px]">
                                      {p.templateName}
                                    </span>
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-zinc-300 whitespace-nowrap">
                              {p.gpuCount}x {p.gpuModel}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant={
                                    p.status === "running"
                                      ? "emerald"
                                      : p.status === "fault_closed" ||
                                          p.status === "failed"
                                        ? "red"
                                        : "default"
                                  }
                                >
                                  {p.status}
                                </Badge>
                                {p.billingPaused && (
                                  <Badge variant="amber">Billing Paused</Badge>
                                )}
                                {p.nodeOffline && (
                                  <Badge variant="red">
                                    <WifiOff className="h-3 w-3" />
                                    Node Offline
                                  </Badge>
                                )}
                              </div>
                              {stopReasonLabel && p.status !== "running" && (
                                <div className="text-[11px] text-zinc-500 mt-1">
                                  {stopReasonLabel}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {p.gpuUtilPercent !== null ? (
                                <span className="inline-flex items-center gap-1 font-mono text-cyan-300">
                                  <Activity className="h-3 w-3" />
                                  {p.gpuUtilPercent}%
                                </span>
                              ) : (
                                <span className="text-zinc-500">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-zinc-300 whitespace-nowrap">
                              {p.gpuHours.toFixed(2)}h
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-zinc-400 whitespace-nowrap">
                              {formatMicroUsd(p.retailRateHrMicroUsd)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-medium text-emerald-400 whitespace-nowrap">
                              {formatMicroUsd(p.totalBilledMicroUsd, 4)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="px-4 py-3 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    Page {safePage} of {totalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
