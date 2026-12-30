"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AppWindow,
  ArrowUpRight,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { PodDoc } from "@/lib/appwrite/config";
import type { PublicCuratedTemplateDoc } from "@/lib/public-docs";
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

const KNOWN_APP_SIGNATURES = [
  "comfyui",
  "vllm",
  "ollama",
  "aitoolkit",
  "ai toolkit",
];

function extractIp(sshCommand?: string | null): string | null {
  if (!sshCommand) return null;
  const match = sshCommand.match(/@([a-zA-Z0-9._:-]+)/);
  return match ? match[1] : null;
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
      .filter(
        ([internal, ext]) =>
          internal !== "22" && internal !== "8888" && ext != null
      )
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

function normalizeImageRepo(img?: string | null): string {
  if (!img) return "";
  return img.trim().toLowerCase().split(":")[0];
}

function isAiAppPod(
  pod: PodDoc,
  aiAppTemplates: PublicCuratedTemplateDoc[]
): boolean {
  if (pod.app_auth_token) return true;

  const tplName = (pod.template_name || "").trim().toLowerCase();
  const customImgRepo = normalizeImageRepo(pod.custom_image);
  const podName = pod.name.trim().toLowerCase();

  for (const tpl of aiAppTemplates) {
    if (tplName && tpl.name.trim().toLowerCase() === tplName) return true;
    const tplRepo = normalizeImageRepo(tpl.docker_image);
    if (customImgRepo && tplRepo && customImgRepo === tplRepo) return true;
    if (tpl.slug && podName.startsWith(`${tpl.slug.toLowerCase()}-`)) {
      return true;
    }
  }

  for (const sig of KNOWN_APP_SIGNATURES) {
    if (tplName.includes(sig) || customImgRepo.includes(sig)) {
      return true;
    }
  }

  return false;
}

type StatusFilter = "all" | "active" | "stopped";

export default function MyAppsPage() {
  const router = useRouter();
  const { user, loading: authLoading, authFetch, refreshProfile } = useAuth();

  const [pods, setPods] = useState<PodDoc[]>([]);
  const [aiAppTemplates, setAiAppTemplates] = useState<
    PublicCuratedTemplateDoc[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [busyPodId, setBusyPodId] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [openMenuPodId, setOpenMenuPodId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    type: "delete" | "reboot";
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

  const loadApps = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setLoading(true);
      else setSyncing(true);
      try {
        const [podsRes, tplRes] = await Promise.all([
          authFetch("/api/pods"),
          aiAppTemplates.length === 0
            ? fetch("/api/templates").catch(() => null)
            : Promise.resolve(null),
        ]);

        const podsData = (await podsRes.json()) as {
          pods?: PodDoc[];
          error?: string;
        };
        if (!podsRes.ok) {
          throw new Error(podsData.error || "Failed to load deployed apps");
        }
        setPods(podsData.pods || []);

        if (tplRes && tplRes.ok) {
          const tplData = (await tplRes.json()) as {
            templates?: PublicCuratedTemplateDoc[];
          };
          setAiAppTemplates(
            (tplData.templates || []).filter((t) => t.category === "ai_app")
          );
        }
      } catch (err) {
        if (!silent) {
          toast.error(
            err instanceof Error ? err.message : "Failed to load deployed apps"
          );
        }
      } finally {
        if (!silent) setLoading(false);
        setSyncing(false);
      }
    },
    [user, authFetch, aiAppTemplates.length]
  );

  useEffect(() => {
    if (!authLoading && user) {
      void loadApps();
    } else if (!authLoading && !user) {
      setLoading(false);
    }
  }, [authLoading, user, loadApps]);

  const appPods = useMemo(
    () => pods.filter((p) => isAiAppPod(p, aiAppTemplates)),
    [pods, aiAppTemplates]
  );

  const hasStartingApp = appPods.some((p) => p.status === "starting");

  useEffect(() => {
    if (!user || !hasStartingApp) return;
    const id = setInterval(() => {
      void loadApps(true);
    }, 6000);
    return () => clearInterval(id);
  }, [user, hasStartingApp, loadApps]);

  function copyText(text: string, label: string, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    void navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  }

  async function executeTerminate(pod: PodDoc) {
    setBusyPodId(pod.$id);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to stop app");
      toast.success(`App "${pod.template_name || pod.name}" terminated`);
      await Promise.all([loadApps(true), refreshProfile()]);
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
      if (!res.ok) throw new Error(data.error || "Failed to restart app");
      toast.success(`Restart initiated for ${pod.template_name || pod.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Restart failed");
    } finally {
      setBusyPodId(null);
    }
  }

  const activeCount = useMemo(
    () =>
      appPods.filter((p) => p.status === "running" || p.status === "starting")
        .length,
    [appPods]
  );
  const stoppedCount = useMemo(
    () =>
      appPods.filter((p) => p.status !== "running" && p.status !== "starting")
        .length,
    [appPods]
  );

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appPods.filter((pod) => {
      const isActive = pod.status === "running" || pod.status === "starting";
      if (statusFilter === "active" && !isActive) return false;
      if (statusFilter === "stopped" && isActive) return false;
      if (!q) return true;
      const appUrl =
        extractPrimaryAppUrl(pod.ports_json, pod.ssh_command) || "";
      return (
        pod.name.toLowerCase().includes(q) ||
        pod.gpu_model.toLowerCase().includes(q) ||
        (pod.template_name || "").toLowerCase().includes(q) ||
        appUrl.toLowerCase().includes(q) ||
        pod.$id.toLowerCase().includes(q)
      );
    });
  }, [appPods, statusFilter, searchQuery]);

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              My Apps
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Access your running AI apps, copy web URLs, and review past app
              deployments.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadApps(true)}
              disabled={syncing}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
              />
              Sync
            </Button>
            <Link href="/apps">
              <Button size="sm">
                <Plus className="h-3.5 w-3.5" />
                Deploy App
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
            <AppWindow className="h-10 w-10 text-zinc-500 mx-auto" />
            <p className="text-sm text-zinc-400">
              Sign in to view your running AI apps and deployment history.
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
                    { id: "all", label: "All Apps", count: appPods.length },
                    { id: "active", label: "Running", count: activeCount },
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
                  placeholder="Search apps, GPU, URL..."
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>

            {/* Provisioning Notice */}
            {hasStartingApp && (
              <div className="flex items-center gap-2.5 rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400 shrink-0" />
                <span>
                  One or more apps are starting up. Status and app URLs
                  auto-refresh every 6 seconds.
                </span>
              </div>
            )}

            {/* Sub-header count */}
            <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-500">
              <span>
                Showing {filteredApps.length} of {appPods.length} apps
              </span>
              <Link
                href="/billing"
                className="text-zinc-400 hover:text-emerald-400 underline underline-offset-4 normal-case font-sans"
              >
                Billing statements →
              </Link>
            </div>

            {filteredApps.length === 0 ? (
              <Card className="p-12 text-center space-y-4">
                <Sparkles className="h-10 w-10 text-zinc-600 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-white">
                    {appPods.length === 0
                      ? "No deployed apps yet"
                      : "No apps match your filter"}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {appPods.length === 0
                      ? "Launch ComfyUI, vLLM, Ollama, or Ostris AI Toolkit with instant web URLs and zero SSH setup."
                      : "Try clearing your search or switching tabs."}
                  </p>
                </div>
                {appPods.length === 0 && (
                  <Link href="/apps">
                    <Button size="sm">
                      <Sparkles className="h-3.5 w-3.5" />
                      Deploy App
                    </Button>
                  </Link>
                )}
              </Card>
            ) : (
              <div className="space-y-2.5">
                {filteredApps.map((pod) => {
                  const isActive =
                    pod.status === "running" || pod.status === "starting";
                  const isRunning = pod.status === "running";
                  const primaryAppUrl = isActive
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
                        {/* Left: Status + App Name + Access URL */}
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

                          {/* App Title + URL / Metadata */}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors truncate">
                                {pod.template_name || pod.name}
                              </span>
                              <span className="rounded border border-zinc-800 bg-zinc-950/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                                {pod.name}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-zinc-400">
                              {primaryAppUrl ? (
                                <span
                                  onClick={(e) =>
                                    copyText(primaryAppUrl, "App URL", e)
                                  }
                                  className="inline-flex items-center gap-1.5 text-emerald-300/90 hover:text-emerald-200 transition-colors"
                                  title="Click to copy App URL"
                                >
                                  <Globe className="h-3 w-3 text-emerald-400 shrink-0" />
                                  <span className="truncate max-w-[260px] sm:max-w-[360px]">
                                    {primaryAppUrl}
                                  </span>
                                  <Copy className="h-3 w-3 text-zinc-500 shrink-0" />
                                </span>
                              ) : pod.status === "starting" ? (
                                <span className="inline-flex items-center gap-1.5 text-cyan-300/90 font-sans">
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  Preparing app access URL...
                                </span>
                              ) : (
                                <span className="text-zinc-500 font-sans">
                                  Started{" "}
                                  {new Date(pod.started_at).toLocaleString()}
                                  {pod.stopped_at
                                    ? ` • Stopped ${new Date(pod.stopped_at).toLocaleString()}`
                                    : ""}
                                </span>
                              )}

                              {isActive && pod.app_auth_token && (
                                <button
                                  type="button"
                                  onClick={(e) =>
                                    copyText(
                                      pod.app_auth_token!,
                                      "App password",
                                      e
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-amber-300/90 hover:text-amber-200 font-sans cursor-pointer"
                                >
                                  <KeyRound className="h-3 w-3" />
                                  Copy Password
                                </button>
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

                        {/* Right: Open App + Price + Quick Menu */}
                        <div className="flex items-center gap-3 shrink-0">
                          {isRunning && primaryAppUrl && (
                            <a
                              href={primaryAppUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Button size="sm">
                                <ExternalLink className="h-3.5 w-3.5" />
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
                              aria-label="App actions"
                            >
                              {busyPodId === pod.$id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <MoreHorizontal className="h-4 w-4" />
                              )}
                            </button>

                            {menuOpen && (
                              <div className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/70 overflow-hidden">
                                {/* App Details Mini-Header */}
                                <div className="border-b border-zinc-800/80 px-3.5 py-3 space-y-1.5 bg-zinc-900/40">
                                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                                    App Details
                                  </div>
                                  <div className="grid grid-cols-[64px_1fr] gap-y-1 text-[11px]">
                                    <span className="text-zinc-500">GPU</span>
                                    <span className="font-mono text-zinc-200 truncate">
                                      {pod.gpu_count}× {pod.gpu_model}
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

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuPodId(null);
                                      router.push(`/pods/${pod.$id}`);
                                    }}
                                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-200 hover:bg-zinc-900 hover:text-white cursor-pointer"
                                  >
                                    <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" />
                                    App details &amp; logs
                                  </button>

                                  {isRunning && (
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
                                      Restart App
                                    </button>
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
                                        Stop &amp; Delete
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

      {/* Confirmation Dialog */}
      <AlertDialog
        open={confirmState !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmState(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmState?.type === "delete"
                ? `Stop & delete "${confirmState.pod.template_name || confirmState.pod.name}"?`
                : `Restart "${confirmState?.pod.template_name || confirmState?.pod.name}"?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmState?.type === "delete"
                ? "This immediately terminates the underlying GPU instance and stops hourly billing. Any unsaved files on ephemeral disk will be lost."
                : "This restarts the app container on the same GPU host. The app will be briefly unavailable while restarting."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={
                confirmState?.type === "delete"
                  ? "bg-red-600 text-white hover:bg-red-500"
                  : undefined
              }
              onClick={() => {
                if (!confirmState) return;
                const current = confirmState;
                setConfirmState(null);
                if (current.type === "delete") {
                  void executeTerminate(current.pod);
                } else {
                  void executeReboot(current.pod);
                }
              }}
            >
              {confirmState?.type === "delete" ? "Stop & Delete" : "Restart"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
