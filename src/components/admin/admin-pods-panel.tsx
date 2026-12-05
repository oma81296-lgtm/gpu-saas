"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Copy,
  FileText,
  History,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type { AdminPodRow } from "@/app/api/admin/pods/route";
import type { PublicPodEvent } from "@/app/api/pods/[id]/events/route";
import { formatMicroUsd } from "@/lib/brand";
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
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

const ABUSE_SIGNAL_RE =
  /\b(xmrig|lolminer|t-rex|gminer|nbminer|phoenixminer|ethminer|cpuminer|ccminer|srbminer|bzminer|stratum\+tcp|stratum\+ssl|pool\.minexmr|nicehash|hashrate|masscan|zmap|nmap|hping3?|slowloris|ddos|synflood|torsocks|proxychains|hydra|sqlmap|metasploit)\b/i;

function extractSseLogLine(rawLine: string): string | null {
  const line = rawLine.replace(/\r$/, "");
  if (!line) return null;
  if (
    line.startsWith(":") ||
    line.startsWith("event:") ||
    line.startsWith("id:") ||
    line.startsWith("retry:")
  ) {
    return null;
  }
  if (line.startsWith("data:")) {
    const payload = line.startsWith("data: ") ? line.slice(6) : line.slice(5);
    if (!payload || payload === "[DONE]") return null;
    if (payload.startsWith("{") && payload.endsWith("}")) {
      try {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        if (typeof parsed.log === "string") return parsed.log;
        if (typeof parsed.line === "string") return parsed.line;
        if (typeof parsed.message === "string") return parsed.message;
        if (typeof parsed.data === "string") return parsed.data;
        if (parsed.done === true) return null;
      } catch {
        // Plain text fallback
      }
    }
    return payload;
  }
  return line;
}

function statusBadgeVariant(
  status: AdminPodRow["status"]
): "emerald" | "cyan" | "red" | "default" {
  if (status === "running") return "emerald";
  if (status === "starting") return "cyan";
  if (status === "failed" || status === "fault_closed") return "red";
  return "default";
}

export function AdminPodsPanel() {
  const { authFetch } = useAuth();
  const [statusFilter, setStatusFilter] = useState<"active" | "all" | "stopped">(
    "active"
  );
  const [search, setSearch] = useState("");
  const [pods, setPods] = useState<AdminPodRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Selected pod for Logs & Events inspector modal
  const [inspectPod, setInspectPod] = useState<AdminPodRow | null>(null);
  const [inspectTab, setInspectTab] = useState<"container" | "events">("container");
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logTail, setLogTail] = useState<number>(200);
  const [logFollow, setLogFollow] = useState<boolean>(true);
  const [logSearch, setLogSearch] = useState<string>("");
  const [onlyFlagged, setOnlyFlagged] = useState<boolean>(false);
  const [logsStreaming, setLogsStreaming] = useState<boolean>(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [logsNonce, setLogsNonce] = useState<number>(0);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const [events, setEvents] = useState<PublicPodEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState<boolean>(false);
  const [eventsError, setEventsError] = useState<string | null>(null);

  // Terminate confirmation
  const [terminateTarget, setTerminateTarget] = useState<AdminPodRow | null>(null);
  const [terminating, setTerminating] = useState<boolean>(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadPods = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (search.trim()) qs.set("search", search.trim());
      const res = await authFetch(`/api/admin/pods?${qs.toString()}`);
      const data = (await res.json()) as { pods?: AdminPodRow[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to load pods");
      if (mountedRef.current) {
        setPods(data.pods || []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load pods");
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [authFetch, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPods();
    }, 180);
    return () => clearTimeout(t);
  }, [loadPods]);

  const loadEvents = useCallback(
    async (podId: string) => {
      setEventsLoading(true);
      setEventsError(null);
      try {
        const res = await authFetch(`/api/pods/${podId}/events`);
        const data = (await res.json()) as {
          events?: PublicPodEvent[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Failed to load events");
        if (mountedRef.current) {
          setEvents(data.events || []);
        }
      } catch (err) {
        if (mountedRef.current) {
          setEventsError(
            err instanceof Error ? err.message : "Failed to load events"
          );
        }
      } finally {
        if (mountedRef.current) setEventsLoading(false);
      }
    },
    [authFetch]
  );

  function openInspector(pod: AdminPodRow) {
    const active = pod.status === "running" || pod.status === "starting";
    setInspectPod(pod);
    setInspectTab(active ? "container" : "events");
    setLogLines([]);
    setLogsError(null);
    setLogSearch("");
    setOnlyFlagged(false);
    setEvents([]);
    setEventsError(null);
  }

  // Load lifecycle events when inspector is open on Events tab
  useEffect(() => {
    if (!inspectPod || inspectTab !== "events") return;
    void loadEvents(inspectPod.id);
  }, [inspectPod, inspectTab, loadEvents]);

  // Stream container logs when inspector is open on Container tab for active pod
  useEffect(() => {
    if (!inspectPod || inspectTab !== "container") return;
    const isActive =
      inspectPod.status === "running" || inspectPod.status === "starting";
    if (!isActive) return;

    const controller = new AbortController();
    setLogsStreaming(true);
    setLogsError(null);
    setLogLines([]);

    (async () => {
      try {
        const res = await authFetch(
          `/api/pods/${inspectPod.id}/logs?tail=${logTail}&follow=${logFollow ? "true" : "false"}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `Failed to load logs (${res.status})`);
        }
        if (!res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n");
          buffer = parts.pop() || "";

          const incoming: string[] = [];
          for (const part of parts) {
            const parsed = extractSseLogLine(part);
            if (parsed !== null) incoming.push(parsed);
          }
          if (incoming.length > 0 && mountedRef.current) {
            setLogLines((prev) => {
              const combined = [...prev, ...incoming];
              return combined.length > 2000
                ? combined.slice(combined.length - 2000)
                : combined;
            });
          }
        }

        if (buffer.trim() && mountedRef.current) {
          const parsed = extractSseLogLine(buffer);
          if (parsed !== null) {
            setLogLines((prev) => [...prev, parsed].slice(-2000));
          }
        }
      } catch (err) {
        if (!controller.signal.aborted && mountedRef.current) {
          setLogsError(
            err instanceof Error ? err.message : "Failed to stream container logs"
          );
        }
      } finally {
        if (!controller.signal.aborted && mountedRef.current) {
          setLogsStreaming(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [inspectPod, inspectTab, logTail, logFollow, logsNonce, authFetch]);

  // Auto-scroll when following
  useEffect(() => {
    if (
      inspectPod &&
      inspectTab === "container" &&
      logFollow &&
      !logSearch.trim() &&
      !onlyFlagged &&
      logBoxRef.current
    ) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logLines, inspectPod, inspectTab, logFollow, logSearch, onlyFlagged]);

  const flaggedCount = useMemo(
    () => logLines.filter((line) => ABUSE_SIGNAL_RE.test(line)).length,
    [logLines]
  );

  const visibleLines = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logLines.filter((line) => {
      if (onlyFlagged && !ABUSE_SIGNAL_RE.test(line)) return false;
      if (q && !line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logLines, logSearch, onlyFlagged]);

  async function handleConfirmTerminate() {
    if (!terminateTarget) return;
    const target = terminateTarget;
    setTerminating(true);
    try {
      const res = await authFetch(`/api/pods/${target.id}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to terminate pod");
      toast.success(`Terminated pod "${target.name}" (${target.userEmail})`);
      setTerminateTarget(null);
      if (inspectPod?.id === target.id) {
        setInspectPod({ ...target, status: "stopped" });
        setInspectTab("events");
      }
      void loadPods();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to terminate pod"
      );
    } finally {
      setTerminating(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & Abuse Monitoring Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-violet-500/25 bg-violet-500/5 px-4 py-3 text-xs text-zinc-300">
        <ShieldAlert className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
        <div>
          Monitor active and recent customer pods, stream live container
          stdout/stderr with automatic ToS keyword flagging (crypto-mining,
          port scanning, DDoS tools), review lifecycle events, and terminate
          abusive workloads immediately.
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900/70 p-0.5">
          {(
            [
              { key: "active", label: "Active Pods" },
              { key: "all", label: "All Pods" },
              { key: "stopped", label: "Stopped / Faulted" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setStatusFilter(item.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                statusFilter === item.key
                  ? "bg-violet-500/25 text-violet-200"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial">
          <div className="relative flex-1 sm:w-72">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by email, pod, GPU, template..."
              className="pl-8 text-xs"
            />
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={loading}
            onClick={() => void loadPods()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Pods Table */}
      <Card className="overflow-x-auto">
        {loading && pods.length === 0 ? (
          <div className="p-4 space-y-2.5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : pods.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Server className="h-8 w-8 text-zinc-600 mx-auto" />
            <p className="text-sm text-zinc-400">
              No pods match the current filter.
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Pod</th>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-4 py-2.5">Hardware / Template</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Rate / Spend</th>
                <th className="px-4 py-2.5">Started</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {pods.map((pod) => {
                const isActive =
                  pod.status === "running" || pod.status === "starting";
                return (
                  <tr key={pod.id} className="hover:bg-zinc-900/40">
                    <td className="px-4 py-3">
                      <div className="font-mono text-zinc-100 font-medium">
                        {pod.name}
                      </div>
                      <div className="font-mono text-[10px] text-zinc-500">
                        {pod.id}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-zinc-200">{pod.userEmail}</div>
                      {pod.userName && (
                        <div className="text-[11px] text-zinc-500">
                          {pod.userName}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-zinc-200">
                        {pod.gpuCount}× {pod.gpuModel}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate max-w-[220px]">
                        {pod.templateName}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={statusBadgeVariant(pod.status)}>
                        {pod.status}
                      </Badge>
                      {pod.stopReason && (
                        <div className="text-[10px] text-zinc-500 mt-0.5 font-mono">
                          {pod.stopReason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      <div className="text-zinc-200">
                        {formatMicroUsd(pod.retailRateHrMicroUsd)}/hr
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {formatMicroUsd(pod.totalBilledMicroUsd)} spent
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-400 whitespace-nowrap">
                      {new Date(pod.startedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openInspector(pod)}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Logs
                        </Button>
                        {isActive && (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => setTerminateTarget(pod)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Terminate
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {/* Pod Logs & Events Inspector Modal */}
      {inspectPod && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <Card className="w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-white font-mono truncate">
                    {inspectPod.name}
                  </h2>
                  <Badge variant={statusBadgeVariant(inspectPod.status)}>
                    {inspectPod.status}
                  </Badge>
                  <span className="text-xs font-mono text-zinc-400">
                    {inspectPod.gpuCount}× {inspectPod.gpuModel}
                  </span>
                </div>
                <div className="text-xs text-zinc-400 mt-0.5 truncate">
                  Owner: <span className="text-zinc-200">{inspectPod.userEmail}</span>{" "}
                  · Template:{" "}
                  <span className="text-zinc-300">{inspectPod.templateName}</span> ·
                  ID: <code className="text-zinc-400">{inspectPod.id}</code>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {(inspectPod.status === "running" ||
                  inspectPod.status === "starting") && (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setTerminateTarget(inspectPod)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Terminate Pod
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectPod(null)}
                  className="text-zinc-400 hover:text-white cursor-pointer p-1"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Controls & Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => setInspectTab("container")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      inspectTab === "container"
                        ? "bg-zinc-800 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Container Logs
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectTab("events")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      inspectTab === "events"
                        ? "bg-zinc-800 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <History className="h-3.5 w-3.5" />
                    Lifecycle Events
                  </button>
                </div>

                {inspectTab === "container" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={logTail}
                      onChange={(e) => setLogTail(Number(e.target.value))}
                      className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-mono text-zinc-200"
                    >
                      <option value={100}>Tail 100</option>
                      <option value={200}>Tail 200</option>
                      <option value={500}>Tail 500</option>
                      <option value={1000}>Tail 1000</option>
                    </select>

                    <Button
                      size="sm"
                      variant={logFollow ? "default" : "secondary"}
                      disabled={
                        inspectPod.status !== "running" &&
                        inspectPod.status !== "starting"
                      }
                      onClick={() => setLogFollow((v) => !v)}
                    >
                      {logFollow ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          Following
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          Follow
                        </>
                      )}
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        inspectPod.status !== "running" &&
                        inspectPod.status !== "starting"
                      }
                      onClick={() => setLogsNonce((n) => n + 1)}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${logsStreaming ? "animate-spin" : ""}`}
                      />
                      Refresh
                    </Button>

                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={logLines.length === 0}
                      onClick={() => {
                        navigator.clipboard.writeText(logLines.join("\n"));
                        toast.success("Logs copied");
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </Button>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={eventsLoading}
                    onClick={() => void loadEvents(inspectPod.id)}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${eventsLoading ? "animate-spin" : ""}`}
                    />
                    Refresh Events
                  </Button>
                )}
              </div>

              {inspectTab === "container" ? (
                inspectPod.status !== "running" &&
                inspectPod.status !== "starting" ? (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-6 text-center space-y-2">
                    <p className="text-xs text-zinc-400">
                      Container stdout/stderr is only available while a pod is
                      active. Switch to Lifecycle Events to inspect its history.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setInspectTab("events")}
                    >
                      View Lifecycle Events
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Search + ToS Flag Filter */}
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <Input
                          value={logSearch}
                          onChange={(e) => setLogSearch(e.target.value)}
                          placeholder="Search log output..."
                          className="pl-8 text-xs font-mono"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setOnlyFlagged((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          onlyFlagged
                            ? "border-red-500/50 bg-red-500/15 text-red-200"
                            : flaggedCount > 0
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                              : "border-zinc-800 bg-zinc-900 text-zinc-400"
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        ToS Signals ({flaggedCount})
                      </button>
                    </div>

                    {logsError && (
                      <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                        {logsError}
                      </div>
                    )}

                    <div className="rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden">
                      <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-1.5 text-[11px] font-mono text-zinc-500">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              logsStreaming && logFollow
                                ? "bg-emerald-400 animate-pulse"
                                : logsStreaming
                                  ? "bg-cyan-400 animate-pulse"
                                  : "bg-zinc-600"
                            }`}
                          />
                          {logsStreaming && logFollow
                            ? "Streaming live stdout/stderr"
                            : logsStreaming
                              ? "Loading logs..."
                              : `${visibleLines.length} / ${logLines.length} lines`}
                        </span>
                        {logLines.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setLogLines([])}
                            className="text-zinc-500 hover:text-zinc-300 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <div
                        ref={logBoxRef}
                        className="h-96 overflow-auto p-3 font-mono text-xs leading-relaxed space-y-0.5"
                      >
                        {visibleLines.length > 0 ? (
                          visibleLines.map((line, i) => {
                            const flagged = ABUSE_SIGNAL_RE.test(line);
                            return (
                              <div
                                key={i}
                                className={`whitespace-pre-wrap break-all px-1.5 rounded ${
                                  flagged
                                    ? "bg-red-500/15 text-red-200 border-l-2 border-red-400"
                                    : "text-zinc-200"
                                }`}
                              >
                                {line}
                              </div>
                            );
                          })
                        ) : logsStreaming ? (
                          <span className="text-zinc-500">
                            Connecting to container log stream...
                          </span>
                        ) : (
                          <span className="text-zinc-500">
                            {logLines.length > 0
                              ? "No log lines match the current filter."
                              : "No container stdout/stderr output yet."}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-2">
                  {eventsError && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                      {eventsError}
                    </div>
                  )}
                  {eventsLoading && events.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading lifecycle events...
                    </div>
                  ) : events.length === 0 ? (
                    <p className="text-xs text-zinc-400 py-8 text-center">
                      No lifecycle events recorded for this pod yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800 bg-zinc-950/60">
                      {[...events].reverse().map((ev) => (
                        <div key={ev.id} className="p-3.5 text-xs space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant={
                                  ev.error
                                    ? "red"
                                    : ev.toStatus?.toLowerCase() === "running"
                                      ? "emerald"
                                      : "default"
                                }
                              >
                                {ev.subEventType || ev.eventType}
                              </Badge>
                              {(ev.fromStatus || ev.toStatus) && (
                                <span className="font-mono text-zinc-300">
                                  {ev.fromStatus || "—"} → {ev.toStatus || "—"}
                                </span>
                              )}
                              {ev.reason && (
                                <span className="text-zinc-400">
                                  · {ev.reason}
                                </span>
                              )}
                            </div>
                            {ev.createdAt && (
                              <span className="font-mono text-[11px] text-zinc-500">
                                {new Date(ev.createdAt).toLocaleString()}
                              </span>
                            )}
                          </div>
                          {ev.error && (
                            <div className="rounded bg-red-500/10 border border-red-500/20 px-2.5 py-1.5 font-mono text-[11px] text-red-300 break-all">
                              {ev.error}
                            </div>
                          )}
                          {ev.detail && (
                            <div className="font-mono text-[11px] text-zinc-400 break-all">
                              {ev.detail}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Terminate Confirmation Dialog */}
      <AlertDialog
        open={Boolean(terminateTarget)}
        onOpenChange={(open) => {
          if (!open && !terminating) setTerminateTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Terminate pod &quot;{terminateTarget?.name}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This immediately shuts down the customer pod owned by{" "}
              <strong>{terminateTarget?.userEmail}</strong>, stops all running
              processes, and settles final usage billing. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={terminating}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={terminating}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmTerminate();
              }}
            >
              {terminating ? "Terminating..." : "Terminate Pod"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
