"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArchiveRestore,
  ArrowUpRight,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Terminal,
  Trash2,
  Wrench,
} from "lucide-react";
import type { PodDoc } from "@/lib/appwrite/config";
import type { LiumResetGpuResponse } from "@/lib/lium/types";
import { formatMicroUsd } from "@/lib/brand";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, Card, Input } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

function extractIp(sshCommand?: string | null): string | null {
  if (!sshCommand) return null;
  const match = sshCommand.match(/@([a-zA-Z0-9._:-]+)/);
  return match ? match[1] : null;
}

function countPorts(portsJson?: string | null): number {
  if (!portsJson) return 0;
  try {
    const parsed = JSON.parse(portsJson) as unknown;
    if (Array.isArray(parsed)) return parsed.length;
    if (parsed && typeof parsed === "object") {
      return Object.keys(parsed as Record<string, unknown>).length;
    }
    return 0;
  } catch {
    return 0;
  }
}

function extractPrimaryAppUrl(
  portsJson?: string | null,
  sshCommand?: string | null
): string | null {
  if (!portsJson) return null;
  try {
    const parsed = JSON.parse(portsJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const ip = extractIp(sshCommand);
    const entries = Object.entries(parsed as Record<string, unknown>)
      .filter(([internal, ext]) => internal !== "22" && internal !== "8888" && ext != null)
      .sort(([a], [b]) => Number(a) - Number(b));

    for (const [, externalRaw] of entries) {
      const external = String(externalRaw);
      if (external.startsWith("http://") || external.startsWith("https://")) {
        return external;
      }
      if (ip) {
        return `http://${ip}:${external}`;
      }
    }
    return null;
  } catch {
    return null;
  }
}

type StatusFilter = "all" | "active" | "stopped";

export default function PodsPage() {
  const router = useRouter();
  const { user, loading: authLoading, authFetch, refreshProfile } = useAuth();

  const [pods, setPods] = useState<PodDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [busyPodId, setBusyPodId] = useState<string | null>(null);
  const [gpuResetting, setGpuResetting] = useState<Record<string, string>>({});

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [openMenuPodId, setOpenMenuPodId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    type: "delete" | "reboot" | "reset-gpu";
    pod: PodDoc;
  } | null>(null);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuPodId(null);
      }
    }
    if (openMenuPodId) {
      document.addEventListener("mousedown", handleOutsideClick);
      return () =>
        document.removeEventListener("mousedown", handleOutsideClick);
    }
  }, [openMenuPodId]);

  const loadPods = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setLoading(true);
      else setSyncing(true);
      try {
        const res = await authFetch("/api/pods");
        const data = (await res.json()) as { pods?: PodDoc[]; error?: string };
        if (!res.ok) throw new Error(data.error || "Failed to load pods");
        setPods(data.pods || []);
      } catch (err) {
        if (!silent) {
          toast.error(
            err instanceof Error ? err.message : "Failed to load pods"
          );
        }
      } finally {
        if (!silent) setLoading(false);
        setSyncing(false);
      }
    },
    [user, authFetch]
  );

  useEffect(() => {
    if (!authLoading && user) {
      void loadPods();
    } else if (!authLoading && !user) {
      setLoading(false);
    }
  }, [authLoading, user, loadPods]);

  const hasStartingPod = pods.some((p) => p.status === "starting");

  useEffect(() => {
    if (!user || !hasStartingPod) return;
    const id = setInterval(() => {
      void loadPods(true);
    }, 6000);
    return () => clearInterval(id);
  }, [user, hasStartingPod, loadPods]);

  function copyText(text: string, label: string, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  }

  async function executeTerminate(pod: PodDoc) {
    setBusyPodId(pod.$id);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to terminate pod");
      toast.success(`Pod "${pod.name}" terminated`);
      await Promise.all([loadPods(true), refreshProfile()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to terminate");
    } finally {
      setBusyPodId(null);
    }
  }

  async function executeReboot(pod: PodDoc) {
    setBusyPodId(pod.$id);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/reboot`, {
        method: "POST",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to reboot pod");
      toast.success(`Reboot initiated for ${pod.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reboot failed");
    } finally {
      setBusyPodId(null);
    }
  }

  async function executeResetGpu(pod: PodDoc) {
    setBusyPodId(pod.$id);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/reset-gpu`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        reset?: LiumResetGpuResponse;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "GPU reset failed");
      const reqId = data.reset?.request_id;
      toast.success(`GPU reset started on ${pod.name}`);
      if (reqId) {
        setGpuResetting((prev) => ({ ...prev, [pod.$id]: reqId }));
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          try {
            const stRes = await authFetch(
              `/api/pods/${pod.$id}/reset-gpu?requestId=${encodeURIComponent(reqId)}`
            );
            const stData = (await stRes.json()) as {
              reset?: LiumResetGpuResponse;
            };
            const st = (stData.reset?.status || "").toLowerCase();
            if (st === "done" || st === "completed" || st === "succeeded") {
              clearInterval(poll);
              setGpuResetting((prev) => {
                const next = { ...prev };
                delete next[pod.$id];
                return next;
              });
              toast.success(`GPU reset completed on ${pod.name}`);
            } else if (st === "failed" || st === "error" || attempts >= 24) {
              clearInterval(poll);
              setGpuResetting((prev) => {
                const next = { ...prev };
                delete next[pod.$id];
                return next;
              });
              if (st === "failed" || st === "error") {
                toast.error(
                  stData.reset?.error?.message || "GPU reset failed"
                );
              }
            }
          } catch {
            if (attempts >= 24) {
              clearInterval(poll);
              setGpuResetting((prev) => {
                const next = { ...prev };
                delete next[pod.$id];
                return next;
              });
            }
          }
        }, 5000);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "GPU reset failed");
    } finally {
      setBusyPodId(null);
    }
  }

  const activeCount = useMemo(
    () =>
      pods.filter((p) => p.status === "running" || p.status === "starting")
        .length,
    [pods]
  );
  const stoppedCount = useMemo(
    () =>
      pods.filter((p) => p.status !== "running" && p.status !== "starting")
        .length,
    [pods]
  );

  const filteredPods = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pods.filter((pod) => {
      const isActive = pod.status === "running" || pod.status === "starting";
      if (statusFilter === "active" && !isActive) return false;
      if (statusFilter === "stopped" && isActive) return false;
      if (!q) return true;
      const ip = extractIp(pod.ssh_command) || "";
      return (
        pod.name.toLowerCase().includes(q) ||
        pod.gpu_model.toLowerCase().includes(q) ||
        (pod.template_name || "").toLowerCase().includes(q) ||
        ip.toLowerCase().includes(q) ||
        pod.$id.toLowerCase().includes(q)
      );
    });
  }, [pods, statusFilter, searchQuery]);

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Your Pods
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Manage your GPU instances, monitor real-time telemetry, and connect via SSH or JupyterLab.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadPods(true)}
              disabled={syncing}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              Sync
            </Button>
            <Link href="/browse">
              <Button size="sm">
                <Plus className="h-3.5 w-3.5" />
                Deploy GPU
              </Button>
            </Link>
          </div>
        </div>

        {/* Auth / Loading / Empty / List */}
        {authLoading || loading ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-64 rounded-lg" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        ) : !user ? (
          <Card className="p-10 text-center space-y-4">
            <Server className="h-10 w-10 text-zinc-500 mx-auto" />
            <p className="text-sm text-zinc-400">
              Sign in to manage your GPU pods and inspect real-time metrics.
            </p>
            <Link href="/login">
              <Button>Sign in</Button>
            </Link>
          </Card>
        ) : (
          <>
            {/* Tabs + Search Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "all", label: "All Instances", count: pods.length },
                    { id: "active", label: "Active", count: activeCount },
                    { id: "stopped", label: "History", count: stoppedCount },
                  ] as const
                ).map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-zinc-900 text-white border border-zinc-700"
                          : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${
                          active
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-zinc-800 text-zinc-400"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search pods, GPU, IP..."
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>

            {/* Provisioning Notice */}
            {hasStartingPod && (
              <div className="flex items-center gap-2.5 rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400 shrink-0" />
                <span>
                  One or more pods are provisioning. Status auto-refreshes every
                  6 seconds — click a pod to open its live telemetry page.
                </span>
              </div>
            )}

            {/* Sub-header count */}
            <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-500">
              <span>
                Showing {filteredPods.length} of {pods.length} pods
              </span>
              <Link
                href="/billing"
                className="text-zinc-400 hover:text-emerald-400 underline underline-offset-4 normal-case font-sans"
              >
                Billing statements →
              </Link>
            </div>

            {filteredPods.length === 0 ? (
              <Card className="p-12 text-center space-y-4">
                <Server className="h-10 w-10 text-zinc-600 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-white">
                    {pods.length === 0
                      ? "No GPU pods yet"
                      : "No pods match your filter"}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {pods.length === 0
                      ? "Deploy an on-demand Secure-tier GPU from the marketplace in seconds."
                      : "Try clearing your search or switching tabs."}
                  </p>
                </div>
                {pods.length === 0 && (
                  <Link href="/browse">
                    <Button size="sm">Browse GPUs</Button>
                  </Link>
                )}
              </Card>
            ) : (
              <div className="space-y-2.5">
                {filteredPods.map((pod) => {
                  const isActive =
                    pod.status === "running" || pod.status === "starting";
                  const isRunning = pod.status === "running";
                  const ip = extractIp(pod.ssh_command);
                  const portCount = countPorts(pod.ports_json);
                  const primaryAppUrl = isRunning
                    ? extractPrimaryAppUrl(pod.ports_json, pod.ssh_command)
                    : null;
                  const menuOpen = openMenuPodId === pod.$id;

                  return (
                    <div
                      key={pod.$id}
                      onClick={() => router.push(`/pods/${pod.$id}`)}
                      className={`group relative rounded-xl border transition-all cursor-pointer px-4 py-3.5 ${
                        isActive
                          ? "border-zinc-800 bg-zinc-900/70 hover:border-emerald-500/40 hover:bg-zinc-900"
                          : "border-zinc-800/70 bg-zinc-950/60 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        {/* Left: Status + Name + Inline SSH */}
                        <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
                          {/* Status Pill */}
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider shrink-0 ${
                              pod.status === "running"
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : pod.status === "starting"
                                  ? "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                                  : pod.status === "failed" ||
                                      pod.status === "fault_closed"
                                    ? "border-red-500/30 bg-red-500/10 text-red-300"
                                    : "border-zinc-800 bg-zinc-900 text-zinc-400"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                pod.status === "running"
                                  ? "bg-emerald-400 animate-pulse"
                                  : pod.status === "starting"
                                    ? "bg-cyan-400 animate-pulse"
                                    : pod.status === "failed" ||
                                        pod.status === "fault_closed"
                                      ? "bg-red-400"
                                      : "bg-zinc-500"
                              }`}
                            />
                            {pod.status}
                          </span>

                          {/* Name + SSH + Template */}
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors truncate">
                                {pod.name}
                              </span>
                              {gpuResetting[pod.$id] && (
                                <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
                                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                  Resetting GPU
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-zinc-400">
                              {pod.ssh_command && isActive && (
                                <span
                                  onClick={(e) =>
                                    copyText(
                                      pod.ssh_command!,
                                      "SSH command",
                                      e
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 hover:text-emerald-300 transition-colors"
                                  title="Click to copy SSH command"
                                >
                                  <Terminal className="h-3 w-3 text-zinc-500" />
                                  <span className="truncate max-w-[260px] sm:max-w-[340px]">
                                    {pod.ssh_command}
                                  </span>
                                  <Copy className="h-3 w-3 text-zinc-500" />
                                </span>
                              )}
                              {pod.template_name && (
                                <span className="text-zinc-500 font-sans truncate">
                                  {pod.template_name}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Middle: GPU Spec */}
                        <div className="hidden md:flex items-center gap-1.5 text-xs font-mono text-zinc-200 shrink-0">
                          <span className="text-emerald-400 font-semibold">
                            {pod.gpu_count}×
                          </span>
                          <span>{pod.gpu_model}</span>
                        </div>

                        {/* Right: Price + Open App + Quick Menu */}
                        <div className="flex items-center gap-3 shrink-0">
                          {primaryAppUrl && (
                            <a
                              href={primaryAppUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Button size="sm" variant="secondary">
                                <ExternalLink className="h-3.5 w-3.5 text-emerald-400" />
                                Open App
                              </Button>
                            </a>
                          )}
                          <div className="text-right font-mono">
                            <div className="text-sm font-semibold text-white">
                              {formatMicroUsd(pod.retail_rate_hr_micro_usd)}
                              <span className="text-[11px] font-normal text-zinc-500">
                                /hr
                              </span>
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {formatMicroUsd(pod.total_billed_micro_usd)} spent
                            </div>
                          </div>

                          {/* ⋯ Popover Trigger */}
                          <div
                            className="relative"
                            ref={menuOpen ? menuContainerRef : null}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={busyPodId === pod.$id}
                              onClick={() =>
                                setOpenMenuPodId(menuOpen ? null : pod.$id)
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-white transition-colors cursor-pointer"
                              aria-label="Pod actions"
                            >
                              {busyPodId === pod.$id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <MoreHorizontal className="h-4 w-4" />
                              )}
                            </button>

                            {menuOpen && (
                              <div className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/70 overflow-hidden">
                                {/* Pod Details Mini-Header */}
                                <div className="border-b border-zinc-800/80 px-3.5 py-3 space-y-1.5 bg-zinc-900/40">
                                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                                    Pod Details
                                  </div>
                                  <div className="grid grid-cols-[64px_1fr] gap-y-1 text-[11px]">
                                    <span className="text-zinc-500">IP</span>
                                    <span className="font-mono text-zinc-200 flex items-center gap-1.5 truncate">
                                      {ip || "—"}
                                      {ip && (
                                        <button
                                          type="button"
                                          onClick={(e) =>
                                            copyText(ip, "IP address", e)
                                          }
                                          className="text-zinc-500 hover:text-white cursor-pointer"
                                        >
                                          <Copy className="h-3 w-3" />
                                        </button>
                                      )}
                                    </span>
                                    <span className="text-zinc-500">Ports</span>
                                    <span className="text-zinc-200">
                                      {portCount > 0
                                        ? `${portCount} port${portCount === 1 ? "" : "s"}`
                                        : "—"}
                                    </span>
                                    <span className="text-zinc-500">
                                      Started
                                    </span>
                                    <span className="text-zinc-300 truncate">
                                      {new Date(
                                        pod.started_at
                                      ).toLocaleString()}
                                    </span>
                                  </div>
                                </div>

                                {/* Actions List */}
                                <div className="p-1.5 space-y-0.5 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPodId(null);
                                      router.push(`/pods/${pod.$id}`);
                                    }}
                                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                  >
                                    <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" />
                                    Open pod page
                                  </button>

                                  {primaryAppUrl && (
                                    <a
                                      href={primaryAppUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => setOpenMenuPodId(null)}
                                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-emerald-300 hover:bg-zinc-900 hover:text-emerald-200"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5 text-emerald-400" />
                                      Open App URL
                                    </a>
                                  )}

                                  {isRunning && pod.jupyter_url && (
                                    <a
                                      href={pod.jupyter_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => setOpenMenuPodId(null)}
                                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5 text-cyan-400" />
                                      Open JupyterLab
                                    </a>
                                  )}

                                  {isRunning && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuPodId(null);
                                          setConfirmState({
                                            type: "reboot",
                                            pod,
                                          });
                                        }}
                                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                      >
                                        <RotateCcw className="h-3.5 w-3.5 text-zinc-400" />
                                        Reboot
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuPodId(null);
                                          setConfirmState({
                                            type: "reset-gpu",
                                            pod,
                                          });
                                        }}
                                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                      >
                                        <Wrench className="h-3.5 w-3.5 text-zinc-400" />
                                        Reset GPU
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuPodId(null);
                                          router.push(
                                            `/pods/${pod.$id}?tab=backups`
                                          );
                                        }}
                                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                      >
                                        <ArchiveRestore className="h-3.5 w-3.5 text-zinc-400" />
                                        Backup
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuPodId(null);
                                          router.push(
                                            `/pods/${pod.$id}?tab=terminal`
                                          );
                                        }}
                                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                      >
                                        <Terminal className="h-3.5 w-3.5 text-zinc-400" />
                                        Quick Exec
                                      </button>
                                    </>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPodId(null);
                                      router.push("/billing");
                                    }}
                                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                  >
                                    <FileText className="h-3.5 w-3.5 text-zinc-400" />
                                    Billing statement
                                  </button>

                                  {isActive && (
                                    <div className="mt-1 border-t border-zinc-800/80 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenuPodId(null);
                                          setConfirmState({
                                            type: "delete",
                                            pod,
                                          });
                                        }}
                                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-red-400 hover:bg-red-500/10 hover:text-red-300 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Delete
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Shadcn Confirmation AlertDialog */}
      <AlertDialog
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open) setConfirmState(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmState?.type === "delete"
                ? `Delete pod "${confirmState.pod.name}"?`
                : confirmState?.type === "reboot"
                  ? `Reboot pod "${confirmState.pod.name}"?`
                  : confirmState
                    ? `Reset GPU on "${confirmState.pod.name}"?`
                    : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmState?.type === "delete"
                ? "This will permanently terminate the pod, delete any local container files outside persistent volumes, and stop per-second billing immediately."
                : confirmState?.type === "reboot"
                  ? "Active processes will restart while keeping your pod IP, SSH port, and storage intact."
                  : "Running CUDA workloads will be interrupted to recover the GPU from hangs or out-of-memory states."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={
                confirmState?.type === "delete" ? "destructive" : "default"
              }
              onClick={() => {
                if (!confirmState) return;
                const { type, pod } = confirmState;
                setConfirmState(null);
                if (type === "delete") void executeTerminate(pod);
                else if (type === "reboot") void executeReboot(pod);
                else if (type === "reset-gpu") void executeResetGpu(pod);
              }}
            >
              {confirmState?.type === "delete"
                ? "Delete Pod"
                : confirmState?.type === "reboot"
                  ? "Reboot Pod"
                  : "Reset GPU"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
