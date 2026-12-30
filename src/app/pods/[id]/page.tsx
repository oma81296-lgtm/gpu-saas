"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Box,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { PodDoc } from "@/lib/appwrite/config";
import type { LiumBackupConfig, LiumResetGpuResponse } from "@/lib/lium/types";
import type { NormalizedPodUtilization } from "@/app/api/pods/[id]/utilization/route";
import type { PublicPodEvent } from "@/app/api/pods/[id]/events/route";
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
import { Badge, Button, Card, Input, Label } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

interface PodLiveMeta {
  ipAddress?: string | null;
  location?: string | null;
  cpuName?: string | null;
  cpuCount?: number | null;
  ramTotalGb?: number | null;
  uploadMbps?: number | null;
  downloadMbps?: number | null;
  volumeEncryption?: string | null;
  localVolumePath?: string | null;
  volumeLimitGb?: number | null;
  attachedVolumeName?: string | null;
  attachedVolumePath?: string | null;
  dockerImage?: string | null;
  appAuthToken?: string | null;
  gpuDriver?: string | null;
  phase?: string | null;
  createProgress?: {
    stage?: string;
    message?: string;
  } | null;
}

interface PortRow {
  internal: string;
  external: string;
  service: string;
  href: string | null;
}

const KNOWN_PORT_SERVICES: Record<string, string> = {
  "22": "SSH",
  "8888": "JupyterLab",
  "8000": "Unsloth Studio / vLLM",
  "8188": "ComfyUI",
  "8675": "AI Toolkit UI",
  "11434": "Ollama API",
  "7860": "Gradio / WebUI",
  "3000": "Web App",
  "8080": "HTTP Service",
};

function parsePortRows(
  portsJson: string | null | undefined,
  ipAddress: string | null | undefined
): PortRow[] {
  if (!portsJson) return [];
  try {
    const parsed = JSON.parse(portsJson) as unknown;
    const rows: PortRow[] = [];
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [internal, externalRaw] of Object.entries(
        parsed as Record<string, unknown>
      )) {
        if (externalRaw === null || externalRaw === undefined) continue;
        const external = String(externalRaw);
        const isUrl =
          external.startsWith("http://") || external.startsWith("https://");
        const href = isUrl
          ? external
          : internal !== "22" && ipAddress
            ? `http://${ipAddress}:${external}`
            : null;
        rows.push({
          internal,
          external,
          service: KNOWN_PORT_SERVICES[internal] || "TCP / HTTP",
          href,
        });
      }
    }
    return rows.sort((a, b) => Number(a.internal) - Number(b.internal));
  } catch {
    return [];
  }
}

function formatBytesToGb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 GB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb < 0.01) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (gb < 10) return `${gb.toFixed(2)} GB`;
  return `${gb.toFixed(1)} GB`;
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function MetricBar({
  pct,
  color = "emerald",
}: {
  pct: number;
  color?: "emerald" | "cyan" | "amber";
}) {
  const width = clampPct(pct);
  const barClass =
    color === "cyan"
      ? "bg-cyan-400"
      : color === "amber"
        ? "bg-amber-400"
        : width >= 85
          ? "bg-amber-400"
          : "bg-emerald-400";
  return (
    <div className="h-1.5 w-full rounded-full bg-zinc-800/90 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-500 ${barClass}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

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
        // Not valid JSON; treat as plain text line
      }
    }
    return payload;
  }
  return line;
}

type DetailTab = "utilization" | "ports" | "logs" | "backups" | "terminal";

export default function PodDetailsPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const podId = params?.id;

  const { user, loading: authLoading, authFetch, refreshProfile } = useAuth();

  const initialTab = (searchParams?.get("tab") as DetailTab) || "utilization";
  const [activeTab, setActiveTab] = useState<DetailTab>(
    ["utilization", "ports", "logs", "backups", "terminal"].includes(initialTab)
      ? initialTab
      : "utilization"
  );

  const [pod, setPod] = useState<PodDoc | null>(null);
  const [liveMeta, setLiveMeta] = useState<PodLiveMeta | null>(null);
  const [utilization, setUtilization] = useState<NormalizedPodUtilization | null>(
    null
  );
  const [utilUpdatedAt, setUtilUpdatedAt] = useState<string | null>(null);
  const [utilLoading, setUtilLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [resetRequestId, setResetRequestId] = useState<string | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [showAppAuth, setShowAppAuth] = useState(false);
  const [cachedAppAuth, setCachedAppAuth] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    "delete" | "reboot" | "reset-gpu" | null
  >(null);

  // Backups tab state
  const [backupConfigs, setBackupConfigs] = useState<LiumBackupConfig[]>([]);
  const [backupName, setBackupName] = useState("");
  const [backupPath, setBackupPath] = useState("/root/checkpoints");
  const [frequencyHours, setFrequencyHours] = useState("6");
  const [retentionDays, setRetentionDays] = useState("7");
  const [backupSubmitting, setBackupSubmitting] = useState(false);

  // Terminal / Exec tab state
  const [execCmd, setExecCmd] = useState("nvidia-smi");
  const [execRunning, setExecRunning] = useState(false);
  const [execOutput, setExecOutput] = useState<{
    stdout: string;
    stderr: string;
    exitCode: number | null;
    durationMs?: number;
  } | null>(null);

  // Ports edit & SSH tunnel state
  const [editPortsOpen, setEditPortsOpen] = useState(false);

  // Attach persistent volume (via reboot) modal state
  const [attachVolOpen, setAttachVolOpen] = useState(false);
  const [availableVolumes, setAvailableVolumes] = useState<
    Array<{
      $id: string;
      name: string;
      description?: string | null;
      current_size_gb: number;
      attachedPodName?: string | null;
    }>
  >([]);
  const [volumesLoading, setVolumesLoading] = useState(false);
  const [selectedVolumeId, setSelectedVolumeId] = useState("");
  const [attachingVolume, setAttachingVolume] = useState(false);
  const [draftPorts, setDraftPorts] = useState<number[]>([22]);
  const [newPortInput, setNewPortInput] = useState("");
  const [portsSaving, setPortsSaving] = useState(false);
  const [tunnelRemotePort, setTunnelRemotePort] = useState("7860");
  const [tunnelLocalPort, setTunnelLocalPort] = useState("");

  // Logs & Events tab state
  const [logsSubTab, setLogsSubTab] = useState<"container" | "events">("container");
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logTail, setLogTail] = useState<number>(200);
  const [logFollow, setLogFollow] = useState<boolean>(true);
  const [logsStreaming, setLogsStreaming] = useState<boolean>(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [logsNonce, setLogsNonce] = useState<number>(0);
  const logBoxRef = useRef<HTMLPreElement | null>(null);
  const [podEvents, setPodEvents] = useState<PublicPodEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState<boolean>(false);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!podId) return;
    try {
      const saved = window.sessionStorage.getItem(`voltgpu:app-auth:${podId}`);
      if (saved) setCachedAppAuth(saved);
    } catch {
      // ignore storage errors
    }
  }, [podId]);

  const loadPod = useCallback(
    async (silent = false) => {
      if (!user || !podId) return;
      if (!silent) setLoading(true);
      try {
        const res = await authFetch(`/api/pods/${podId}`);
        const data = (await res.json()) as {
          pod?: PodDoc;
          liveMeta?: PodLiveMeta | null;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Failed to load pod");
        if (!mountedRef.current) return;
        setPod(data.pod || null);
        setLiveMeta(data.liveMeta || null);
        if (data.pod) {
          const defaultBackupName = `${data.pod.name}-snapshot`;
          setBackupName((prev) => prev || defaultBackupName);
        }
      } catch (err) {
        if (!silent) {
          toast.error(err instanceof Error ? err.message : "Failed to load pod");
        }
      } finally {
        if (!silent && mountedRef.current) setLoading(false);
      }
    },
    [user, podId, authFetch]
  );

  const loadUtilization = useCallback(
    async (showSpinner = false) => {
      if (!user || !podId) return;
      if (showSpinner) setUtilLoading(true);
      try {
        const res = await authFetch(`/api/pods/${podId}/utilization`);
        const data = (await res.json()) as {
          utilization?: NormalizedPodUtilization | null;
          updatedAt?: string;
        };
        if (!mountedRef.current) return;
        if (res.ok) {
          setUtilization(data.utilization ?? null);
          setUtilUpdatedAt(data.updatedAt || new Date().toISOString());
        }
      } catch {
        // Non-fatal telemetry poll error
      } finally {
        if (showSpinner && mountedRef.current) setUtilLoading(false);
      }
    },
    [user, podId, authFetch]
  );

  const loadBackupConfigs = useCallback(async () => {
    if (!user || !podId) return;
    try {
      const res = await authFetch(`/api/pods/${podId}/backup`);
      const data = (await res.json()) as { configs?: LiumBackupConfig[] };
      if (res.ok && mountedRef.current) {
        setBackupConfigs(data.configs || []);
      }
    } catch {
      // ignore
    }
  }, [user, podId, authFetch]);

  useEffect(() => {
    if (!authLoading && user && podId) {
      void loadPod();
    } else if (!authLoading && !user) {
      setLoading(false);
    }
  }, [authLoading, user, podId, loadPod]);

  // Auto-poll pod status every 6s while starting
  useEffect(() => {
    if (!user || !pod || pod.status !== "starting") return;
    const id = setInterval(() => {
      void loadPod(true);
    }, 6000);
    return () => clearInterval(id);
  }, [user, pod, loadPod]);

  // Real-time telemetry auto-poll every 5s while running
  useEffect(() => {
    if (!user || !pod || pod.status !== "running") return;
    void loadUtilization(true);
    const id = setInterval(() => {
      void loadUtilization(false);
    }, 5000);
    return () => clearInterval(id);
  }, [user, pod?.status, loadUtilization]);

  useEffect(() => {
    if (activeTab === "backups" && pod?.$id && pod.status === "running") {
      void loadBackupConfigs();
    }
  }, [activeTab, pod?.$id, pod?.status, loadBackupConfigs]);

  const loadPodEvents = useCallback(async () => {
    if (!user || !podId) return;
    setEventsLoading(true);
    setEventsError(null);
    try {
      const res = await authFetch(`/api/pods/${podId}/events`);
      const data = (await res.json()) as {
        events?: PublicPodEvent[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to load pod events");
      if (mountedRef.current) {
        setPodEvents(data.events || []);
      }
    } catch (err) {
      if (mountedRef.current) {
        setEventsError(
          err instanceof Error ? err.message : "Failed to load pod events"
        );
      }
    } finally {
      if (mountedRef.current) setEventsLoading(false);
    }
  }, [user, podId, authFetch]);

  // Load pod lifecycle events when switching to Logs -> Events (or on inactive pods)
  useEffect(() => {
    if (activeTab !== "logs" || !user || !pod?.$id) return;
    if (logsSubTab === "events" || (pod.status !== "running" && pod.status !== "starting")) {
      void loadPodEvents();
    }
  }, [activeTab, logsSubTab, user, pod?.$id, pod?.status, loadPodEvents]);

  // Stream container logs when on Logs -> Container tab for active pods
  useEffect(() => {
    if (
      activeTab !== "logs" ||
      logsSubTab !== "container" ||
      !user ||
      !pod?.$id ||
      (pod.status !== "running" && pod.status !== "starting")
    ) {
      return;
    }

    const controller = new AbortController();
    setLogsStreaming(true);
    setLogsError(null);
    setLogLines([]);

    (async () => {
      try {
        const res = await authFetch(
          `/api/pods/${pod.$id}/logs?tail=${logTail}&follow=${logFollow ? "true" : "false"}`,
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
  }, [
    activeTab,
    logsSubTab,
    user,
    pod?.$id,
    pod?.status,
    logTail,
    logFollow,
    logsNonce,
    authFetch,
  ]);

  // Auto-scroll container logs to bottom when new lines arrive while following
  useEffect(() => {
    if (activeTab === "logs" && logsSubTab === "container" && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logLines, activeTab, logsSubTab]);

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  }

  async function executeReboot() {
    if (!pod) return;
    setActionBusy("reboot");
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/reboot`, {
        method: "POST",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to reboot pod");
      toast.success(`Reboot initiated for ${pod.name}`);
      setTimeout(() => void loadPod(true), 8000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reboot failed");
    } finally {
      setActionBusy(null);
    }
  }

  async function openAttachVolumeModal() {
    setAttachVolOpen(true);
    setVolumesLoading(true);
    try {
      const res = await authFetch("/api/volumes");
      const data = (await res.json()) as {
        volumes?: Array<{
          $id: string;
          name: string;
          description?: string | null;
          current_size_gb: number;
          attachedPodName?: string | null;
        }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to load volumes");
      const list = data.volumes || [];
      setAvailableVolumes(list);
      setSelectedVolumeId((prev) =>
        list.some((v) => v.$id === prev) ? prev : list[0]?.$id || ""
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load volumes");
    } finally {
      setVolumesLoading(false);
    }
  }

  async function handleAttachVolume() {
    if (!pod || !selectedVolumeId) return;
    setAttachingVolume(true);
    setActionBusy("attach-volume");
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/reboot`, {
        method: "POST",
        body: JSON.stringify({ volumeId: selectedVolumeId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to attach volume");
      const chosen = availableVolumes.find((v) => v.$id === selectedVolumeId);
      toast.success(
        `Attaching "${chosen?.name || "volume"}" and rebooting ${pod.name}`
      );
      setAttachVolOpen(false);
      setTimeout(() => void loadPod(true), 8000);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to attach volume"
      );
    } finally {
      setAttachingVolume(false);
      setActionBusy(null);
    }
  }

  async function executeResetGpu() {
    if (!pod) return;
    setActionBusy("reset-gpu");
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/reset-gpu`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        reset?: LiumResetGpuResponse;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to trigger GPU reset");
      const reqId = data.reset?.request_id;
      toast.success(`GPU reset started on ${pod.name}`);

      if (reqId) {
        setResetRequestId(reqId);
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
              setResetRequestId(null);
              toast.success(`GPU reset completed on ${pod.name}`);
              void loadUtilization(true);
            } else if (st === "failed" || st === "error" || attempts >= 24) {
              clearInterval(poll);
              setResetRequestId(null);
              if (st === "failed" || st === "error") {
                toast.error(
                  stData.reset?.error?.message ||
                    `GPU reset failed on ${pod.name}`
                );
              }
            }
          } catch {
            if (attempts >= 24) {
              clearInterval(poll);
              setResetRequestId(null);
            }
          }
        }, 5000);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "GPU reset failed");
    } finally {
      setActionBusy(null);
    }
  }

  async function executeTerminate() {
    if (!pod) return;
    setActionBusy("delete");
    try {
      const res = await authFetch(`/api/pods/${pod.$id}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to terminate pod");
      toast.success(`Pod "${pod.name}" terminated`);
      await Promise.all([loadPod(true), refreshProfile()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to terminate");
    } finally {
      setActionBusy(null);
    }
  }

  async function handleTriggerBackup() {
    if (!pod) return;
    setBackupSubmitting(true);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/backup`, {
        method: "POST",
        body: JSON.stringify({
          action: "now",
          name: backupName.trim() || `${pod.name}-snapshot`,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to start backup");
      toast.success("Backup started! Track progress on the Backups page.");
      void loadBackupConfigs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Backup failed");
    } finally {
      setBackupSubmitting(false);
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!pod) return;
    setBackupSubmitting(true);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/backup`, {
        method: "POST",
        body: JSON.stringify({
          action: "schedule",
          backupPath: backupPath.trim(),
          frequencyHours: Number(frequencyHours),
          retentionDays: Number(retentionDays),
        }),
      });
      const data = (await res.json()) as {
        config?: LiumBackupConfig;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to save schedule");
      toast.success("Backup schedule saved");
      if (data.config) {
        setBackupConfigs((prev) => {
          const idx = prev.findIndex((c) => c.id === data.config!.id);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = data.config!;
            return next;
          }
          return [data.config!];
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Schedule failed");
    } finally {
      setBackupSubmitting(false);
    }
  }

  async function handleDeleteSchedule(configId: string) {
    if (!pod) return;
    try {
      const res = await authFetch(
        `/api/pods/${pod.$id}/backup?configId=${encodeURIComponent(configId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Failed to remove schedule");
      setBackupConfigs((prev) => prev.filter((c) => c.id !== configId));
      toast.success("Backup schedule removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    }
  }

  async function handleRunExec(e?: React.FormEvent, overrideCmd?: string) {
    if (e) e.preventDefault();
    const cmd = (overrideCmd ?? execCmd).trim();
    if (!pod || !cmd) return;
    if (overrideCmd) setExecCmd(overrideCmd);
    setExecRunning(true);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/exec`, {
        method: "POST",
        body: JSON.stringify({ command: cmd, timeoutSec: 20 }),
      });
      const data = (await res.json()) as {
        stdout?: string;
        stderr?: string;
        exitCode?: number | null;
        durationMs?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Command execution failed");
      setExecOutput({
        stdout: data.stdout || "",
        stderr: data.stderr || "",
        exitCode: data.exitCode ?? null,
        durationMs: data.durationMs,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Exec failed");
    } finally {
      setExecRunning(false);
    }
  }

  const portRows = useMemo(
    () => parsePortRows(pod?.ports_json, liveMeta?.ipAddress),
    [pod?.ports_json, liveMeta?.ipAddress]
  );

  const appPortRows = useMemo(
    () =>
      portRows.filter(
        (r) => r.internal !== "22" && r.internal !== "8888" && Boolean(r.href)
      ),
    [portRows]
  );

  const resolvedAppAuth =
    pod?.app_auth_token || liveMeta?.appAuthToken || cachedAppAuth;

  const sshTunnelCommand = useMemo(() => {
    if (!pod?.ssh_command) return null;
    const remote = Number(tunnelRemotePort.trim());
    if (!Number.isInteger(remote) || remote < 1 || remote > 65535) return null;
    const localNum = tunnelLocalPort.trim() ? Number(tunnelLocalPort.trim()) : remote;
    const local =
      Number.isInteger(localNum) && localNum >= 1 && localNum <= 65535
        ? localNum
        : remote;
    const sshRest = pod.ssh_command.replace(/^ssh\s+/, "");
    return `ssh -L ${local}:localhost:${remote} ${sshRest}`;
  }, [pod?.ssh_command, tunnelRemotePort, tunnelLocalPort]);

  function openEditPortsModal() {
    const current = portRows
      .map((r) => Number(r.internal))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535);
    setDraftPorts(Array.from(new Set([22, ...current])).sort((a, b) => a - b));
    setNewPortInput("");
    setEditPortsOpen(true);
  }

  function addDraftPorts(raw: string) {
    const tokens = raw
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const valid: number[] = [];
    for (const token of tokens) {
      const n = Number(token);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        toast.error(`Invalid port "${token}" (must be 1–65535)`);
        return;
      }
      valid.push(n);
    }

    setDraftPorts((prev) => {
      const merged = Array.from(new Set([22, ...prev, ...valid])).sort(
        (a, b) => a - b
      );
      if (merged.length > 30) {
        toast.error("At most 30 ports can be exposed per pod");
        return prev;
      }
      return merged;
    });
    setNewPortInput("");
  }

  function removeDraftPort(port: number) {
    if (port === 22) return;
    setDraftPorts((prev) => prev.filter((p) => p !== port));
  }

  async function handleSavePorts() {
    if (!pod) return;
    let portsToSave = draftPorts;
    if (newPortInput.trim()) {
      const tokens = newPortInput
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const parsed: number[] = [];
      for (const token of tokens) {
        const n = Number(token);
        if (!Number.isInteger(n) || n < 1 || n > 65535) {
          toast.error(`Invalid port "${token}" (must be 1–65535)`);
          return;
        }
        parsed.push(n);
      }
      portsToSave = Array.from(new Set([22, ...draftPorts, ...parsed])).sort(
        (a, b) => a - b
      );
      if (portsToSave.length > 30) {
        toast.error("At most 30 ports can be exposed per pod");
        return;
      }
    }

    setPortsSaving(true);
    try {
      const res = await authFetch(`/api/pods/${pod.$id}/ports`, {
        method: "PUT",
        body: JSON.stringify({ ports: portsToSave }),
      });
      const data = (await res.json()) as { pod?: PodDoc; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to update ports");
      if (data.pod) setPod(data.pod);
      setEditPortsOpen(false);
      toast.success(
        "Ports updated! Container is restarting — new mappings will appear automatically."
      );
      setTimeout(() => void loadPod(true), 6000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update ports");
    } finally {
      setPortsSaving(false);
    }
  }

  const avgGpuUtil = useMemo(() => {
    if (!utilization?.gpus?.length) return 0;
    const sum = utilization.gpus.reduce((a, g) => a + g.utilization, 0);
    return Number((sum / utilization.gpus.length).toFixed(1));
  }, [utilization]);

  const avgGpuVram = useMemo(() => {
    if (!utilization?.gpus?.length) return 0;
    const sum = utilization.gpus.reduce((a, g) => a + g.memoryUtilization, 0);
    return Number((sum / utilization.gpus.length).toFixed(2));
  }, [utilization]);

  const isActive = pod?.status === "running" || pod?.status === "starting";
  const isRunning = pod?.status === "running";

  return (
    <AppShell>
      {authLoading || (loading && !pod) ? (
        <div className="space-y-4">
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Skeleton className="h-52 lg:col-span-2 rounded-xl" />
            <Skeleton className="h-52 rounded-xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : !user ? (
        <Card className="p-10 text-center space-y-4">
          <Server className="h-10 w-10 text-zinc-500 mx-auto" />
          <p className="text-sm text-zinc-400">
            Sign in to view pod telemetry and controls.
          </p>
          <Link href="/login">
            <Button>Sign in</Button>
          </Link>
        </Card>
      ) : !pod ? (
        <Card className="p-10 text-center space-y-4">
          <Server className="h-10 w-10 text-zinc-500 mx-auto" />
          <p className="text-sm text-zinc-400">Pod not found.</p>
          <Link href="/pods">
            <Button variant="secondary">Back to Pods</Button>
          </Link>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* Top Bar: Back + Name + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => router.push("/pods")}
                className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Your Pods
              </button>
              <span className="text-zinc-700">/</span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-xs font-mono text-zinc-200 truncate">
                {pod.name}
                <button
                  type="button"
                  onClick={() => copyText(pod.name, "Pod name")}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                  title="Copy pod name"
                >
                  <Copy className="h-3 w-3" />
                </button>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isRunning && (
                <Button size="sm" onClick={() => setConnectOpen(true)}>
                  <Terminal className="h-3.5 w-3.5" />
                  Connect
                </Button>
              )}
              {isRunning && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionBusy !== null}
                  onClick={() => setConfirmAction("reboot")}
                >
                  {actionBusy === "reboot" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Reboot
                </Button>
              )}
              {isRunning && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionBusy !== null || Boolean(resetRequestId)}
                  onClick={() => setConfirmAction("reset-gpu")}
                >
                  {actionBusy === "reset-gpu" || resetRequestId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5" />
                  )}
                  {resetRequestId ? "Resetting GPU..." : "Reset GPU"}
                </Button>
              )}
              {isRunning &&
                !liveMeta?.attachedVolumeName &&
                !liveMeta?.attachedVolumePath && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={actionBusy !== null}
                    onClick={() => void openAttachVolumeModal()}
                  >
                    {actionBusy === "attach-volume" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <HardDrive className="h-3.5 w-3.5" />
                    )}
                    Attach Volume
                  </Button>
                )}
              {isRunning && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setActiveTab("backups")}
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Backup
                </Button>
              )}
              {isActive && (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={actionBusy !== null}
                  onClick={() => setConfirmAction("delete")}
                >
                  {actionBusy === "delete" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Delete
                </Button>
              )}
            </div>
          </div>

          {/* Hero Header */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center justify-center rounded-md bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1 text-lg font-bold font-mono text-emerald-300">
                {pod.gpu_count}X
              </span>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {pod.gpu_model}
              </h1>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider">
                <span
                  className={`h-2 w-2 rounded-full ${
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
                <span
                  className={
                    pod.status === "running"
                      ? "text-emerald-400"
                      : pod.status === "starting"
                        ? "text-cyan-400"
                        : "text-zinc-400"
                  }
                >
                  {pod.status}
                </span>
              </span>
            </div>

            <div className="text-right">
              <div className="text-2xl font-bold font-mono text-white">
                {formatMicroUsd(pod.retail_rate_hr_micro_usd)}
                <span className="text-sm font-normal text-zinc-400">
                  {" "}
                  / HOUR
                </span>
              </div>
              <div className="text-xs text-zinc-400 font-mono">
                Spent {formatMicroUsd(pod.total_billed_micro_usd)} total
              </div>
            </div>
          </div>

          {/* App Access URL Card (prominent for 1-click apps & exposed web services) */}
          {isActive &&
            (appPortRows.length > 0 ||
              (pod.status === "starting" && !pod.jupyter_url)) && (
              <Card className="border-emerald-500/35 bg-emerald-500/[0.06] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      App Access URL
                    </span>
                    {pod.template_name && (
                      <Badge variant="emerald">{pod.template_name}</Badge>
                    )}
                  </div>
                  {pod.status === "starting" && appPortRows.length === 0 && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-cyan-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Provisioning URL...
                    </span>
                  )}
                </div>

                {appPortRows.length > 0 ? (
                  <div className="space-y-2">
                    {appPortRows.map((row) => (
                      <div
                        key={row.internal}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-zinc-800/90 bg-zinc-950/90 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-[11px] font-medium text-zinc-400">
                            {row.service} (port :{row.internal})
                          </div>
                          <a
                            href={row.href!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block font-mono text-xs sm:text-sm text-emerald-300 hover:text-emerald-200 underline underline-offset-4 truncate"
                          >
                            {row.href}
                          </a>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => copyText(row.href!, "App URL")}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy URL
                          </Button>
                          <a
                            href={row.href!}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button size="sm">
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open App
                            </Button>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-300">
                    Your app is starting up. As soon as the container is ready,
                    your direct web access URL will appear here automatically.
                  </p>
                )}

                {resolvedAppAuth && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-zinc-950/80 px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <KeyRound className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span className="text-zinc-400 shrink-0">
                        Access Password:
                      </span>
                      <code className="font-mono text-emerald-200 truncate">
                        {showAppAuth
                          ? resolvedAppAuth
                          : "•".repeat(Math.min(18, resolvedAppAuth.length))}
                      </code>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => setShowAppAuth((v) => !v)}
                      >
                        {showAppAuth ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        {showAppAuth ? "Hide" : "Show"}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 px-2.5 text-xs"
                        onClick={() =>
                          copyText(resolvedAppAuth, "App password")
                        }
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            )}

          {/* Provisioning Banner if Starting */}
          {pod.status === "starting" && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-cyan-500/25 bg-cyan-500/5 px-4 py-3 text-xs text-cyan-200">
              <div className="flex items-center gap-2.5">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-400 shrink-0" />
                <span>
                  {liveMeta?.createProgress?.message ||
                    "Pulling container image and initializing GPU runtime. Auto-updating every 6 seconds..."}
                </span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void loadPod(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync
              </Button>
            </div>
          )}

          {/* SSH Connection Strip */}
          {pod.ssh_command && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950/90 px-4 py-2.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 shrink-0">
                  SSH Connection
                </span>
                <code className="text-xs font-mono text-emerald-300 truncate flex-1">
                  {pod.ssh_command}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(pod.ssh_command!, "SSH command")}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 font-mono px-1">
                Asked for a password? Use the private key matching your saved
                SSH key:{" "}
                <span className="text-zinc-400">
                  ssh -i ~/.ssh/id_ed25519{" "}
                  {pod.ssh_command.replace(/^ssh\s+/, "")}
                </span>
              </p>
            </div>
          )}

          {/* INFO + TEMPLATE Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* INFO Card */}
            <Card className="p-5 lg:col-span-2 space-y-4">
              <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 border-b border-zinc-800/80 pb-2">
                Info
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4 text-xs">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    Pod ID
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-zinc-200">
                    <span className="truncate">{pod.$id}</span>
                    <button
                      type="button"
                      onClick={() => copyText(pod.$id, "Pod ID")}
                      className="text-zinc-500 hover:text-white cursor-pointer shrink-0"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    IP Address
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-zinc-200">
                    <span>{liveMeta?.ipAddress || "—"}</span>
                    {liveMeta?.ipAddress && (
                      <button
                        type="button"
                        onClick={() =>
                          copyText(liveMeta.ipAddress!, "IP address")
                        }
                        className="text-zinc-500 hover:text-white cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    Location
                  </div>
                  <div className="text-zinc-200">
                    {liveMeta?.location || "Secure Cloud"}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    Network
                  </div>
                  <div className="flex items-center gap-3 font-mono text-zinc-200">
                    {liveMeta?.uploadMbps || liveMeta?.downloadMbps ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          <ArrowUp className="h-3 w-3 text-emerald-400" />
                          {liveMeta.uploadMbps ?? "—"} Mbps
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ArrowDown className="h-3 w-3 text-cyan-400" />
                          {liveMeta.downloadMbps ?? "—"} Mbps
                        </span>
                      </>
                    ) : (
                      <span className="text-zinc-500">—</span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    {liveMeta?.attachedVolumePath
                      ? "Attached Volume Path"
                      : "Local Volume Path"}
                  </div>
                  <div className="font-mono text-zinc-200">
                    {liveMeta?.attachedVolumePath ||
                      liveMeta?.localVolumePath ||
                      "/root"}
                    {liveMeta?.attachedVolumeName && (
                      <span className="ml-1.5 text-zinc-400">
                        ({liveMeta.attachedVolumeName})
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    Volume Encryption
                  </div>
                  <div className="inline-flex items-center gap-1.5 text-zinc-200">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    {liveMeta?.volumeEncryption === "ENABLED"
                      ? "Enabled"
                      : liveMeta?.volumeEncryption === "DISABLED"
                        ? "Disabled"
                        : "Standard"}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    CPU
                  </div>
                  <div className="font-mono text-zinc-200 truncate">
                    {liveMeta?.cpuCount && liveMeta?.cpuName
                      ? `${liveMeta.cpuCount}× ${liveMeta.cpuName}`
                      : liveMeta?.cpuName || "—"}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 mb-1">
                    JupyterLab
                  </div>
                  {pod.jupyter_url ? (
                    <div className="flex items-center gap-1.5">
                      <a
                        href={pod.jupyter_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-mono truncate"
                      >
                        Open Lab
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => copyText(pod.jupyter_url!, "Jupyter URL")}
                        className="text-zinc-500 hover:text-white cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-zinc-500">Disabled</span>
                  )}
                </div>
              </div>
            </Card>

            {/* TEMPLATE Card */}
            <Card className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 border-b border-zinc-800/80 pb-2">
                  Template & Runtime
                </div>
                <div className="flex items-start gap-2.5">
                  <Box className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {pod.template_name || "Custom Container"}
                    </div>
                    {liveMeta?.dockerImage && (
                      <div className="text-[11px] font-mono text-zinc-400 break-all mt-0.5">
                        {liveMeta.dockerImage}
                      </div>
                    )}
                  </div>
                </div>

                {(() => {
                  const appAuth =
                    pod.app_auth_token || liveMeta?.appAuthToken || cachedAppAuth;
                  if (!appAuth) return null;
                  const aiToolkitPort = portRows.find((p) => p.internal === "8675");
                  return (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
                          <KeyRound className="h-3.5 w-3.5 shrink-0" />
                          Web UI Password
                        </span>
                        {aiToolkitPort?.href && (
                          <a
                            href={aiToolkitPort.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300"
                          >
                            Open UI
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950/80 px-2.5 py-1.5">
                        <code className="flex-1 font-mono text-xs text-zinc-200 truncate">
                          {showAppAuth ? appAuth : "•".repeat(16)}
                        </code>
                        <button
                          type="button"
                          onClick={() => setShowAppAuth((v) => !v)}
                          className="text-zinc-400 hover:text-white cursor-pointer p-0.5"
                          title={showAppAuth ? "Hide password" : "Reveal password"}
                        >
                          {showAppAuth ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(appAuth, "Web UI password")}
                          className="text-zinc-400 hover:text-white cursor-pointer p-0.5"
                          title="Copy password"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-zinc-800/80 text-xs">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Started
                  </div>
                  <div className="text-zinc-300 mt-0.5">
                    {new Date(pod.started_at).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    GPU Driver
                  </div>
                  <div className="font-mono text-zinc-300 mt-0.5">
                    {liveMeta?.gpuDriver || "NVIDIA CUDA"}
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Tabbed Telemetry / Ports / Backups / Terminal Section */}
          <Card className="overflow-hidden">
            {/* Tabs Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-5 pt-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    {
                      id: "utilization",
                      label: "Utilization",
                      icon: Activity,
                    },
                    {
                      id: "ports",
                      label: `Ports (${portRows.length})`,
                      icon: Globe,
                    },
                    {
                      id: "logs",
                      label: "Logs",
                      icon: FileText,
                    },
                    {
                      id: "backups",
                      label: "Backups",
                      icon: ArchiveRestore,
                    },
                    {
                      id: "terminal",
                      label: "Quick Exec",
                      icon: Terminal,
                    },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                        active
                          ? "border-emerald-400 text-white"
                          : "border-transparent text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === "utilization" && isRunning && (
                <div className="flex items-center gap-2 pb-1.5 text-[11px] font-mono text-zinc-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>
                    Live · 5s
                    {utilUpdatedAt
                      ? ` (${new Date(utilUpdatedAt).toLocaleTimeString()})`
                      : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadUtilization(true)}
                    className="text-zinc-400 hover:text-white cursor-pointer ml-1"
                    title="Refresh metrics now"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${utilLoading ? "animate-spin" : ""}`}
                    />
                  </button>
                </div>
              )}
            </div>

            {/* Tab Content */}
            <div className="p-5">
              {/* UTILIZATION TAB */}
              {activeTab === "utilization" && (
                <>
                  {!isRunning ? (
                    <div className="py-10 text-center text-sm text-zinc-400">
                      {pod.status === "starting"
                        ? "Real-time GPU, CPU, RAM, and storage metrics will appear as soon as the pod finishes booting."
                        : "Real-time metrics are only available while a pod is running."}
                    </div>
                  ) : !utilization ? (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 py-4">
                      <Skeleton className="h-44 rounded-lg" />
                      <Skeleton className="h-44 rounded-lg" />
                      <Skeleton className="h-44 rounded-lg" />
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                      {/* Column 1: CPU, RAM & Storage */}
                      <div className="space-y-6">
                        {/* CPU */}
                        <div className="space-y-2">
                          <div className="flex items-baseline justify-between">
                            <span className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1.5">
                              <Cpu className="h-3.5 w-3.5 text-emerald-400" />
                              CPU Utilization
                            </span>
                            <span className="text-lg font-mono font-semibold text-white">
                              {utilization.cpu?.utilization ?? 0}%
                            </span>
                          </div>
                          <MetricBar pct={utilization.cpu?.utilization ?? 0} />
                          <div className="text-[11px] font-mono text-zinc-500 truncate">
                            {liveMeta?.cpuName
                              ? liveMeta.cpuName
                              : utilization.cpu?.limit
                                ? `${utilization.cpu.limit} vCPU limit`
                                : "Host CPU"}
                          </div>
                        </div>

                        {/* RAM */}
                        {utilization.memory && (
                          <div className="space-y-2">
                            <div className="flex items-baseline justify-between">
                              <span className="text-xs font-medium text-zinc-300">
                                RAM
                              </span>
                              <span className="text-lg font-mono font-semibold text-white">
                                {utilization.memory.utilization}%
                              </span>
                            </div>
                            <MetricBar
                              pct={utilization.memory.utilization}
                              color="cyan"
                            />
                            <div className="flex items-center justify-between text-[11px] font-mono">
                              <span className="text-cyan-400">
                                {formatBytesToGb(utilization.memory.usedBytes)}
                              </span>
                              <span className="text-zinc-400">
                                {formatBytesToGb(utilization.memory.limitBytes)}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Storage */}
                        <div className="space-y-4 pt-2 border-t border-zinc-800/80">
                          <div className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1.5">
                            <HardDrive className="h-3.5 w-3.5 text-zinc-400" />
                            Storage
                          </div>

                          {utilization.storage && (
                            <div className="space-y-1.5">
                              <div className="flex items-baseline justify-between">
                                <div>
                                  <div className="text-xs font-medium text-zinc-200">
                                    Pod disk ({utilization.storage.mountPoint})
                                  </div>
                                  <div className="text-[11px] text-zinc-500">
                                    System, container and pod-local files.
                                  </div>
                                </div>
                                <span className="text-sm font-mono font-semibold text-white">
                                  {utilization.storage.utilization}%
                                </span>
                              </div>
                              <MetricBar
                                pct={utilization.storage.utilization}
                                color="cyan"
                              />
                              <div className="flex items-center justify-between text-[11px] font-mono">
                                <span className="text-cyan-400">
                                  {formatBytesToGb(
                                    utilization.storage.usedBytes
                                  )}
                                </span>
                                <span className="text-zinc-400">
                                  {formatBytesToGb(
                                    utilization.storage.totalBytes
                                  )}
                                </span>
                              </div>
                            </div>
                          )}

                          {utilization.volume && (
                            <div className="space-y-1.5 pt-2 border-t border-zinc-800/60">
                              <div className="flex items-baseline justify-between">
                                <div>
                                  <div className="text-xs font-medium text-zinc-200">
                                    Local volume ({utilization.volume.mountPoint}
                                    )
                                  </div>
                                  <div className="text-[11px] text-zinc-500">
                                    Included in pod price. Use a Persistent
                                    Volume (/mnt) to keep data across pods.
                                  </div>
                                </div>
                                <span className="text-sm font-mono font-semibold text-white">
                                  {utilization.volume.utilization}%
                                </span>
                              </div>
                              <MetricBar
                                pct={utilization.volume.utilization}
                                color="emerald"
                              />
                              <div className="flex items-center justify-between text-[11px] font-mono">
                                <span className="text-emerald-400">
                                  {formatBytesToGb(
                                    utilization.volume.usedBytes
                                  )}
                                </span>
                                <span className="text-zinc-400">
                                  {formatBytesToGb(
                                    utilization.volume.totalBytes
                                  )}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Column 2: GPU Utilization */}
                      <div className="space-y-4">
                        <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2">
                          <span className="text-xs font-medium text-zinc-300">
                            GPU Utilization
                          </span>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[10px] font-mono uppercase text-zinc-500">
                              AVG
                            </span>
                            <span className="text-lg font-mono font-semibold text-white">
                              {avgGpuUtil}%
                            </span>
                          </div>
                        </div>

                        {utilization.gpus.length === 0 ? (
                          <p className="text-xs text-zinc-500">
                            No GPU telemetry reported yet.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {utilization.gpus.map((gpu) => (
                              <div key={gpu.index} className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs font-mono">
                                  <span className="text-zinc-400">
                                    GPU {gpu.index}
                                  </span>
                                  <span className="text-zinc-100">
                                    {gpu.utilization}%
                                  </span>
                                </div>
                                <MetricBar
                                  pct={gpu.utilization}
                                  color="emerald"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Column 3: GPU VRAM */}
                      <div className="space-y-4">
                        <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2">
                          <span className="text-xs font-medium text-zinc-300">
                            GPU VRAM
                          </span>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[10px] font-mono uppercase text-zinc-500">
                              AVG
                            </span>
                            <span className="text-lg font-mono font-semibold text-white">
                              {avgGpuVram}%
                            </span>
                          </div>
                        </div>

                        {utilization.gpus.length === 0 ? (
                          <p className="text-xs text-zinc-500">
                            No VRAM telemetry reported yet.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {utilization.gpus.map((gpu) => (
                              <div key={gpu.index} className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs font-mono">
                                  <span className="text-zinc-400">
                                    GPU {gpu.index}
                                  </span>
                                  <span className="text-zinc-100">
                                    {gpu.memoryUtilization}%
                                  </span>
                                </div>
                                <MetricBar
                                  pct={gpu.memoryUtilization}
                                  color="cyan"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* PORTS TAB */}
              {activeTab === "ports" && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Exposed Container Ports
                      </div>
                      <p className="text-xs text-zinc-400">
                        Public TCP/HTTP mappings forwarded into this pod.
                      </p>
                    </div>
                    {isRunning && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={openEditPortsModal}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Expose / Edit Ports
                      </Button>
                    )}
                  </div>

                  {portRows.length === 0 ? (
                    <p className="text-sm text-zinc-400 py-6 text-center">
                      No exposed ports recorded for this pod yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-800 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                            <th className="py-2 pr-4">Internal Port</th>
                            <th className="py-2 pr-4">External Port</th>
                            <th className="py-2 pr-4">Service</th>
                            <th className="py-2 text-right">Endpoint</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-800/60 font-mono">
                          {portRows.map((row) => (
                            <tr key={`${row.internal}-${row.external}`}>
                              <td className="py-2.5 pr-4 text-zinc-200">
                                :{row.internal}
                              </td>
                              <td className="py-2.5 pr-4 text-emerald-300">
                                :{row.external}
                              </td>
                              <td className="py-2.5 pr-4 text-zinc-400 font-sans">
                                {row.service}
                              </td>
                              <td className="py-2.5 text-right">
                                {row.href ? (
                                  <div className="inline-flex items-center gap-2">
                                    <a
                                      href={row.href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                                    >
                                      {row.href}
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyText(row.href!, `Port ${row.internal}`)
                                      }
                                      className="text-zinc-500 hover:text-white cursor-pointer"
                                    >
                                      <Copy className="h-3 w-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-zinc-500">
                                    {liveMeta?.ipAddress
                                      ? `${liveMeta.ipAddress}:${row.external}`
                                      : `:${row.external}`}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Quick SSH Tunnel (Zero-Downtime Alternative) */}
                  {pod.ssh_command && isRunning && (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
                      <div>
                        <div className="text-xs font-semibold text-white">
                          Quick SSH Tunnel (No Restart)
                        </div>
                        <p className="text-xs text-zinc-400">
                          Forward any unexposed container port to your local
                          machine without restarting the pod.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                        <div className="space-y-1">
                          <Label htmlFor="tunnelRemote">Container Port</Label>
                          <Input
                            id="tunnelRemote"
                            type="number"
                            min={1}
                            max={65535}
                            value={tunnelRemotePort}
                            onChange={(e) => setTunnelRemotePort(e.target.value)}
                            placeholder="7860"
                            className="font-mono text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="tunnelLocal">
                            Local Port (optional)
                          </Label>
                          <Input
                            id="tunnelLocal"
                            type="number"
                            min={1}
                            max={65535}
                            value={tunnelLocalPort}
                            onChange={(e) => setTunnelLocalPort(e.target.value)}
                            placeholder={tunnelRemotePort || "7860"}
                            className="font-mono text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-950/90 px-3 py-2">
                          <code className="text-xs font-mono text-emerald-300 truncate flex-1">
                            {sshTunnelCommand || "Enter a valid port (1–65535)"}
                          </code>
                          <button
                            type="button"
                            disabled={!sshTunnelCommand}
                            onClick={() =>
                              sshTunnelCommand &&
                              copyText(sshTunnelCommand, "SSH tunnel command")
                            }
                            className="text-zinc-400 hover:text-white disabled:opacity-40 cursor-pointer shrink-0"
                            title="Copy SSH tunnel command"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* LOGS TAB */}
              {activeTab === "logs" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950/80 p-0.5">
                      <button
                        type="button"
                        onClick={() => setLogsSubTab("container")}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          logsSubTab === "container"
                            ? "bg-zinc-800 text-white"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Container Logs
                      </button>
                      <button
                        type="button"
                        onClick={() => setLogsSubTab("events")}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          logsSubTab === "events"
                            ? "bg-zinc-800 text-white"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <History className="h-3.5 w-3.5" />
                        Lifecycle Events
                      </button>
                    </div>

                    {logsSubTab === "container" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                          <span>Tail:</span>
                          <select
                            value={logTail}
                            onChange={(e) => setLogTail(Number(e.target.value))}
                            className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-mono text-zinc-200 focus:outline-none focus:border-emerald-500/50"
                          >
                            <option value={100}>100 lines</option>
                            <option value={200}>200 lines</option>
                            <option value={500}>500 lines</option>
                            <option value={1000}>1000 lines</option>
                          </select>
                        </div>

                        <Button
                          size="sm"
                          variant={logFollow ? "default" : "secondary"}
                          disabled={!isActive}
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
                          disabled={!isActive}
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
                          onClick={() =>
                            copyText(logLines.join("\n"), "Container logs")
                          }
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
                        onClick={() => void loadPodEvents()}
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${eventsLoading ? "animate-spin" : ""}`}
                        />
                        Refresh Events
                      </Button>
                    )}
                  </div>

                  {logsSubTab === "container" ? (
                    !isActive ? (
                      <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-6 text-center space-y-2">
                        <p className="text-xs text-zinc-400">
                          Live container logs are only available while the pod is
                          running or starting.
                        </p>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setLogsSubTab("events")}
                        >
                          View Lifecycle Events
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {logsError && (
                          <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                            {logsError}
                          </div>
                        )}
                        <div className="relative rounded-lg border border-zinc-800 bg-zinc-950">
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
                                  : `${logLines.length} lines`}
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
                          <pre
                            ref={logBoxRef}
                            className="h-96 overflow-auto p-4 text-xs font-mono text-zinc-200 whitespace-pre-wrap break-all leading-relaxed"
                          >
                            {logLines.length > 0 ? (
                              logLines.join("\n")
                            ) : logsStreaming ? (
                              <span className="text-zinc-500">
                                Connecting to container log stream...
                              </span>
                            ) : (
                              <span className="text-zinc-500">
                                No container stdout/stderr output yet.
                              </span>
                            )}
                          </pre>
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
                      {eventsLoading && podEvents.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Loading lifecycle events...
                        </div>
                      ) : podEvents.length === 0 ? (
                        <p className="text-xs text-zinc-400 py-8 text-center">
                          No lifecycle events recorded for this pod yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800 bg-zinc-950/60">
                          {[...podEvents].reverse().map((ev) => (
                            <div
                              key={ev.id}
                              className="p-3.5 text-xs space-y-1.5"
                            >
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
              )}

              {/* BACKUPS TAB */}
              {activeTab === "backups" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
                    <div className="text-xs font-semibold text-white">
                      Instant Manual Snapshot
                    </div>
                    <p className="text-xs text-zinc-400">
                      Snapshot <code className="text-zinc-200">/root</code> to
                      cloud storage so you can restore it later or onto a new
                      pod.
                    </p>
                    <div className="flex gap-2">
                      <Input
                        value={backupName}
                        onChange={(e) => setBackupName(e.target.value)}
                        placeholder="checkpoint-v1"
                        disabled={!isRunning}
                      />
                      <Button
                        size="sm"
                        disabled={!isRunning || backupSubmitting}
                        onClick={handleTriggerBackup}
                      >
                        {backupSubmitting ? "Starting..." : "Back Up Now"}
                      </Button>
                    </div>
                    <div className="pt-1">
                      <Link
                        href="/backups"
                        className="text-xs text-emerald-400 hover:text-emerald-300 underline"
                      >
                        View all backups & restore →
                      </Link>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
                    <div className="text-xs font-semibold text-white">
                      Scheduled Backups
                    </div>
                    {backupConfigs.length > 0 && (
                      <div className="space-y-1.5">
                        {backupConfigs.map((cfg) => (
                          <div
                            key={cfg.id}
                            className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
                          >
                            <div className="font-mono text-zinc-200">
                              {cfg.backup_path}{" "}
                              <span className="text-zinc-500 font-sans">
                                · every {cfg.backup_frequency_hours}h · keep{" "}
                                {cfg.retention_days}d
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteSchedule(cfg.id)}
                              className="text-red-400 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleCreateSchedule} className="space-y-3">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-3 sm:col-span-1 space-y-1">
                          <Label htmlFor="detBkPath">Path</Label>
                          <Input
                            id="detBkPath"
                            value={backupPath}
                            onChange={(e) => setBackupPath(e.target.value)}
                            className="font-mono text-xs"
                            disabled={!isRunning}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="detBkFreq">Every (hrs)</Label>
                          <Input
                            id="detBkFreq"
                            type="number"
                            min={1}
                            max={168}
                            value={frequencyHours}
                            onChange={(e) => setFrequencyHours(e.target.value)}
                            disabled={!isRunning}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="detBkRet">Keep (days)</Label>
                          <Input
                            id="detBkRet"
                            type="number"
                            min={1}
                            max={90}
                            value={retentionDays}
                            onChange={(e) => setRetentionDays(e.target.value)}
                            disabled={!isRunning}
                          />
                        </div>
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        variant="secondary"
                        disabled={!isRunning || backupSubmitting}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        {backupConfigs.length > 0
                          ? "Update Schedule"
                          : "Add Schedule"}
                      </Button>
                    </form>
                  </div>
                </div>
              )}

              {/* QUICK EXEC / TERMINAL TAB */}
              {activeTab === "terminal" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-zinc-400">Quick presets:</span>
                    {[
                      "nvidia-smi",
                      "df -h",
                      "ps aux | head -n 20",
                      "ls -la /root /mnt",
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={!isRunning || execRunning}
                        onClick={() => void handleRunExec(undefined, preset)}
                        className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-mono text-zinc-300 hover:border-emerald-500/40 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => void handleRunExec(e)}
                    className="flex gap-2"
                  >
                    <Input
                      value={execCmd}
                      onChange={(e) => setExecCmd(e.target.value)}
                      placeholder="Enter shell command (e.g. nvidia-smi)"
                      className="font-mono text-xs"
                      disabled={!isRunning || execRunning}
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!isRunning || execRunning || !execCmd.trim()}
                    >
                      {execRunning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      Run
                    </Button>
                  </form>

                  {execOutput && (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                        <span>
                          Exit code:{" "}
                          <span
                            className={
                              execOutput.exitCode === 0
                                ? "text-emerald-400"
                                : "text-red-400"
                            }
                          >
                            {execOutput.exitCode ?? "null"}
                          </span>
                        </span>
                        {execOutput.durationMs != null && (
                          <span>{execOutput.durationMs} ms</span>
                        )}
                      </div>
                      {execOutput.stdout && (
                        <pre className="text-xs font-mono text-zinc-200 whitespace-pre-wrap overflow-x-auto max-h-80">
                          {execOutput.stdout}
                        </pre>
                      )}
                      {execOutput.stderr && (
                        <pre className="text-xs font-mono text-red-400 whitespace-pre-wrap overflow-x-auto max-h-60">
                          {execOutput.stderr}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* Connect Modal */}
          {connectOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
              <Card className="w-full max-w-lg p-6 space-y-5 bg-zinc-950">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-5 w-5 text-emerald-400" />
                    <h2 className="text-base font-semibold text-white">
                      Connect to {pod.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConnectOpen(false)}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {pod.ssh_command && (
                  <div className="space-y-1.5">
                    <Label>Direct Terminal SSH</Label>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2">
                      <code className="text-xs font-mono text-emerald-300 truncate">
                        {pod.ssh_command}
                      </code>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => copyText(pod.ssh_command!, "SSH command")}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}

                {pod.jupyter_url && (
                  <div className="space-y-1.5">
                    <Label>JupyterLab Browser IDE</Label>
                    <div className="flex gap-2">
                      <a
                        href={pod.jupyter_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1"
                      >
                        <Button className="w-full" size="sm">
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open JupyterLab
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => copyText(pod.jupyter_url!, "Jupyter URL")}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}

                {portRows.filter((p) => p.href).length > 0 && (
                  <div className="space-y-1.5">
                    <Label>Exposed HTTP Services</Label>
                    <div className="flex flex-wrap gap-2">
                      {portRows
                        .filter((p) => p.href)
                        .map((p) => (
                          <a
                            key={p.internal}
                            href={p.href!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono text-zinc-200 hover:border-emerald-500/40"
                          >
                            <Globe className="h-3 w-3 text-emerald-400" />
                            {p.service} (:{p.internal})
                            <ExternalLink className="h-3 w-3 text-zinc-500" />
                          </a>
                        ))}
                    </div>
                  </div>
                )}

                <div className="flex justify-end pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setConnectOpen(false)}
                  >
                    Close
                  </Button>
                </div>
              </Card>
            </div>
          )}

          {/* Expose / Edit Ports Modal */}
          {editPortsOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
              <Card className="w-full max-w-lg p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">
                    Expose / Edit Ports — {pod.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => !portsSaving && setEditPortsOpen(false)}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    Saving port changes <strong>restarts the container</strong>.
                    Files in <code className="text-amber-100">/root</code> and
                    attached <code className="text-amber-100">/mnt</code>{" "}
                    volumes are preserved, but running processes will stop and
                    external port numbers may change.
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Exposed Internal Ports</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {draftPorts.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-mono text-zinc-200"
                      >
                        :{p}
                        {KNOWN_PORT_SERVICES[String(p)] && (
                          <span className="text-[10px] font-sans text-zinc-400">
                            ({KNOWN_PORT_SERVICES[String(p)]})
                          </span>
                        )}
                        {p !== 22 && (
                          <button
                            type="button"
                            onClick={() => removeDraftPort(p)}
                            className="text-zinc-500 hover:text-red-400 cursor-pointer"
                            title={`Remove port ${p}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="addPortInput">Add Port(s)</Label>
                  <div className="flex gap-2">
                    <Input
                      id="addPortInput"
                      value={newPortInput}
                      onChange={(e) => setNewPortInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addDraftPorts(newPortInput);
                        }
                      }}
                      placeholder="e.g. 7860 or 3000, 8000"
                      className="font-mono text-xs"
                      disabled={portsSaving}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={portsSaving || !newPortInput.trim()}
                      onClick={() => addDraftPorts(newPortInput)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] text-zinc-500">Quick add:</span>
                    {[3000, 7860, 8000, 8080, 8188, 8888, 11434]
                      .filter((p) => !draftPorts.includes(p))
                      .map((p) => (
                        <button
                          key={p}
                          type="button"
                          disabled={portsSaving}
                          onClick={() => addDraftPorts(String(p))}
                          className="rounded border border-zinc-800 bg-zinc-900/80 px-2 py-0.5 text-[11px] font-mono text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300 cursor-pointer"
                        >
                          +{p}
                        </button>
                      ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={portsSaving}
                    onClick={() => setEditPortsOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={portsSaving}
                    onClick={handleSavePorts}
                  >
                    {portsSaving ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Restarting...
                      </>
                    ) : (
                      "Save & Restart Pod"
                    )}
                  </Button>
                </div>
              </Card>
            </div>
          )}
          {/* Attach Persistent Volume Modal */}
          {attachVolOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
              <Card className="w-full max-w-lg p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-white">
                      Attach Volume — {pod.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => !attachingVolume && setAttachVolOpen(false)}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p>
                      Attaching a volume <strong>reboots the pod</strong> and
                      mounts it at <code className="text-amber-100">/mnt</code>.
                      Files in{" "}
                      <code className="text-amber-100">
                        {liveMeta?.localVolumePath || "/root"}
                      </code>{" "}
                      are preserved, but running processes and other container
                      files will be lost.
                    </p>
                    <p className="text-amber-200/90">
                      Once attached, a volume cannot be swapped or detached
                      without terminating the pod.
                    </p>
                  </div>
                </div>

                {volumesLoading ? (
                  <div className="space-y-2 py-2">
                    <Skeleton className="h-9 w-full bg-zinc-800/80" />
                    <Skeleton className="h-4 w-48 bg-zinc-800/80" />
                  </div>
                ) : availableVolumes.length === 0 ? (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 text-center space-y-2.5">
                    <p className="text-xs text-zinc-400">
                      You don&apos;t have any active persistent volumes yet.
                    </p>
                    <Link href="/volumes">
                      <Button size="sm" variant="secondary">
                        <Plus className="h-3.5 w-3.5" />
                        Create Volume
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="attachVolumeSelect">
                      Select Persistent Volume
                    </Label>
                    <select
                      id="attachVolumeSelect"
                      value={selectedVolumeId}
                      onChange={(e) => setSelectedVolumeId(e.target.value)}
                      disabled={attachingVolume}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    >
                      {availableVolumes.map((v) => (
                        <option key={v.$id} value={v.$id}>
                          {v.name} ({v.current_size_gb.toFixed(2)} GB)
                          {v.attachedPodName
                            ? ` — shared with ${v.attachedPodName}`
                            : ""}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const chosen = availableVolumes.find(
                        (v) => v.$id === selectedVolumeId
                      );
                      return chosen?.description ? (
                        <p className="text-xs text-zinc-400">
                          {chosen.description}
                        </p>
                      ) : null;
                    })()}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={attachingVolume}
                    onClick={() => setAttachVolOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      attachingVolume ||
                      volumesLoading ||
                      !selectedVolumeId
                    }
                    onClick={() => void handleAttachVolume()}
                  >
                    {attachingVolume ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Attaching & Rebooting...
                      </>
                    ) : (
                      "Attach & Reboot Pod"
                    )}
                  </Button>
                </div>
              </Card>
            </div>
          )}

          {/* Shadcn Confirmation AlertDialog */}
          <AlertDialog
            open={Boolean(confirmAction)}
            onOpenChange={(open) => {
              if (!open) setConfirmAction(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {confirmAction === "delete"
                    ? `Delete pod "${pod.name}"?`
                    : confirmAction === "reboot"
                      ? `Reboot pod "${pod.name}"?`
                      : `Reset GPU on "${pod.name}"?`}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {confirmAction === "delete"
                    ? "This will permanently terminate the pod, delete any local container files outside persistent volumes, and stop per-second billing immediately."
                    : confirmAction === "reboot"
                      ? "Active processes will restart while keeping your pod IP, SSH port, and storage intact."
                      : "Running CUDA workloads will be interrupted to recover the GPU from hangs or out-of-memory states."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant={
                    confirmAction === "delete" ? "destructive" : "default"
                  }
                  onClick={() => {
                    const act = confirmAction;
                    setConfirmAction(null);
                    if (act === "delete") void executeTerminate();
                    else if (act === "reboot") void executeReboot();
                    else if (act === "reset-gpu") void executeResetGpu();
                  }}
                >
                  {confirmAction === "delete"
                    ? "Delete Pod"
                    : confirmAction === "reboot"
                      ? "Reboot Pod"
                      : "Reset GPU"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </AppShell>
  );
}
