"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Container,
  Cpu,
  Dices,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Plus,
  Rocket,
  Server,
  Sparkles,
  Terminal,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import type {
  BackupDoc,
  SshKeyDoc,
  VolumeDoc,
} from "@/lib/appwrite/config";
import type { PublicCuratedTemplateDoc } from "@/lib/public-docs";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import { formatMicroUsd, formatUsd, usdToMicroUsd } from "@/lib/brand";
import { CUSTOM_DOCKER_ENABLED } from "@/lib/features";
import { useAuth } from "./auth-provider";
import { useTopUp } from "./topup-provider";
import { Badge, Button, Input, Label, Select, Textarea } from "./ui/primitives";

interface DeployWizardProps {
  node: PublicMarketplaceGpuNode | null;
  templates: PublicCuratedTemplateDoc[];
  onClose: () => void;
}

type WizardStep = 1 | 2 | 3;

interface EnvRow {
  id: string;
  key: string;
  value: string;
  secret: boolean;
}

const STEPS: Array<{
  id: WizardStep;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 1,
    label: "Hardware & Template",
    shortLabel: "Compute",
    description: "GPU count, pod name & runtime image",
  },
  {
    id: 2,
    label: "Access & Storage",
    shortLabel: "Storage",
    description: "SSH keys, Jupyter, volumes & backups",
  },
  {
    id: 3,
    label: "Review & Launch",
    shortLabel: "Launch",
    description: "Cost runway & one-click deploy",
  },
];

const POD_NAME_REGEX = /^[a-zA-Z0-9._-]+$/;

const PORT_HINTS: Record<number, string> = {
  22: "SSH",
  80: "HTTP",
  443: "HTTPS",
  3000: "App",
  7860: "Gradio",
  8000: "API",
  8080: "Web",
  8188: "ComfyUI",
  8675: "AI Toolkit",
  8888: "Jupyter",
};

function generatePodName(gpuModel: string) {
  const slug = gpuModel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${slug || "gpu"}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function parsePortList(raw: string): number[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((p) => parseInt(p.trim(), 10))
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535)
    )
  );
}

function formatRunwayHours(balanceMicro: number, hourlyUsd: number): string {
  if (hourlyUsd <= 0) return "—";
  const balanceUsd = balanceMicro / 1_000_000;
  const hrs = balanceUsd / hourlyUsd;
  if (hrs < 0.1) return "< 0.1 hrs";
  if (hrs < 24) return `~${hrs.toFixed(1)} hrs`;
  const days = hrs / 24;
  return `~${days.toFixed(1)} days (${Math.round(hrs)} hrs)`;
}

function SwitchToggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
        checked
          ? "bg-emerald-500 border-emerald-400"
          : "bg-zinc-800 border-zinc-700"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-zinc-950 shadow-sm transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function DeployWizard({ node, templates, onClose }: DeployWizardProps) {
  const router = useRouter();
  const { user, authFetch, refreshProfile } = useAuth();
  const { openTopUpModal } = useTopUp();

  const [step, setStep] = useState<WizardStep>(1);

  // Step 1: Hardware & Template
  const [podName, setPodName] = useState("");
  const [gpuCount, setGpuCount] = useState(1);
  const [mode, setMode] = useState<"curated" | "custom">("curated");
  const activeMode = CUSTOM_DOCKER_ENABLED ? mode : "curated";
  const [templateCategory, setTemplateCategory] = useState<
    "all" | "base" | "notebook"
  >("all");
  const computeTemplates = useMemo(
    () => templates.filter((t) => t.category !== "ai_app"),
    [templates]
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState("");

  // Custom Docker state
  const [customImage, setCustomImage] = useState(
    "pytorch/pytorch:2.5.1-cuda12.4-cudnn9-devel"
  );
  const [customPortList, setCustomPortList] = useState<number[]>([22, 8888]);
  const [portInput, setPortInput] = useState("");
  const [envRows, setEnvRows] = useState<EnvRow[]>([]);
  const [bulkEnvMode, setBulkEnvMode] = useState(false);
  const [bulkEnvText, setBulkEnvText] = useState("");
  const [startupCommands, setStartupCommands] = useState("");

  // Step 2: Access & Storage
  const [enableJupyter, setEnableJupyter] = useState(true);
  const [sshKeys, setSshKeys] = useState<SshKeyDoc[]>([]);
  const [selectedKeyIds, setSelectedKeyIds] = useState<string[]>([]);
  const [volumes, setVolumes] = useState<VolumeDoc[]>([]);
  const [selectedVolumeId, setSelectedVolumeId] = useState("");
  const [enableVolumeEncryption, setEnableVolumeEncryption] = useState(false);
  const [enableBackups, setEnableBackups] = useState(false);
  const [backups, setBackups] = useState<BackupDoc[]>([]);
  const [selectedBackupId, setSelectedBackupId] = useState("");
  const [restorePath, setRestorePath] = useState("/root/restored");

  // Step 3: Launch state
  const [launching, setLaunching] = useState(false);
  const [launchStage, setLaunchStage] = useState<0 | 1 | 2>(0);

  // Reset all settings to defaults whenever the modal closes or opens for a node
  useEffect(() => {
    setStep(1);
    setMode("curated");
    setTemplateCategory("all");
    setSelectedTemplateId(computeTemplates[0]?.$id || "");
    setCustomImage("pytorch/pytorch:2.5.1-cuda12.4-cudnn9-devel");
    setCustomPortList([22, 8888]);
    setPortInput("");
    setEnvRows([]);
    setBulkEnvMode(false);
    setBulkEnvText("");
    setStartupCommands("");
    setEnableJupyter(true);
    setSelectedKeyIds([]);
    setSelectedVolumeId("");
    setEnableVolumeEncryption(false);
    setEnableBackups(false);
    setSelectedBackupId("");
    setRestorePath("/root");
    setLaunching(false);
    setLaunchStage(0);

    if (node) {
      setPodName(generatePodName(node.gpuModel));
      setGpuCount(node.availableGpuCount || 1);
    } else {
      setPodName("");
      setGpuCount(1);
    }
  }, [node, computeTemplates]);

  // Fetch user resources when modal opens
  useEffect(() => {
    if (!node || !user) return;
    authFetch("/api/ssh-keys")
      .then((r) => r.json())
      .then((data: { keys?: SshKeyDoc[] }) => {
        const list = data.keys || [];
        setSshKeys(list);
        if (list.length > 0) setSelectedKeyIds([list[0].$id]);
      })
      .catch(() => setSshKeys([]));

    authFetch("/api/volumes")
      .then((r) => r.json())
      .then((data: { volumes?: VolumeDoc[] }) => {
        setVolumes(data.volumes || []);
      })
      .catch(() => setVolumes([]));

    authFetch("/api/backups")
      .then((r) => r.json())
      .then((data: { backups?: BackupDoc[] }) => {
        setBackups((data.backups || []).filter((b) => b.status === "completed"));
      })
      .catch(() => setBackups([]));
  }, [node, user, authFetch]);

  // Escape key closes modal (when not launching)
  useEffect(() => {
    if (!node) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !launching) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [node, launching, onClose]);

  const gpuOptions = useMemo(() => {
    if (!node) return [1];
    const min = Math.max(1, node.minRentableGpuCount || 1);
    const max = Math.max(min, node.availableGpuCount || 1);
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
  }, [node]);

  const filteredTemplates = useMemo(() => {
    if (templateCategory === "all") return computeTemplates;
    return computeTemplates.filter((t) => t.category === templateCategory);
  }, [computeTemplates, templateCategory]);

  const selectedTemplate = useMemo(
    () => computeTemplates.find((t) => t.$id === selectedTemplateId),
    [computeTemplates, selectedTemplateId]
  );

  const selectedVolume = useMemo(
    () => volumes.find((v) => v.$id === selectedVolumeId),
    [volumes, selectedVolumeId]
  );

  const selectedBackup = useMemo(
    () => backups.find((b) => b.$id === selectedBackupId),
    [backups, selectedBackupId]
  );

  const parseBulkEnv = useCallback((text: string): EnvRow[] => {
    const rows: EnvRow[] = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf("=");
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        const looksSecret = /token|key|secret|pass|auth/i.test(key);
        rows.push({
          id: `${key}-${Math.random().toString(36).slice(2, 8)}`,
          key,
          value,
          secret: looksSecret,
        });
      }
    }
    return rows;
  }, []);

  const buildEnvRecord = useCallback((): Record<string, string> => {
    const sourceRows = bulkEnvMode ? parseBulkEnv(bulkEnvText) : envRows;
    const out: Record<string, string> = {};
    for (const row of sourceRows) {
      const k = row.key.trim();
      if (k) out[k] = row.value.trim();
    }
    return out;
  }, [bulkEnvMode, bulkEnvText, envRows, parseBulkEnv]);

  if (!node) return null;

  const totalVramGb = node.vramPerGpuGb * gpuCount;
  const retailHr = node.retailPricePerGpuHr * gpuCount;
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
  const runwayPercent = user
    ? Math.min(100, Math.round((user.balanceMicroUsd / Math.max(1, minBufferMicro * 4)) * 100))
    : 0;

  const podNameTrimmed = podName.trim();
  const podNameError =
    podNameTrimmed.length < 2
      ? "Pod name must be at least 2 characters."
      : podNameTrimmed.length > 64
        ? "Pod name must be 64 characters or less."
        : !POD_NAME_REGEX.test(podNameTrimmed)
          ? "Use only letters, numbers, dots, underscores, or hyphens."
          : null;

  const restorePathError =
    selectedBackupId &&
    restorePath.trim() &&
    restorePath.trim() !== "/root" &&
    !restorePath.trim().startsWith("/root/")
      ? "Restore path must be /root or inside /root/"
      : null;

  const sshKeyError =
    user && selectedKeyIds.length === 0
      ? sshKeys.length === 0
        ? "Add an SSH key to your account before deploying a pod."
        : "Select at least one SSH key to continue."
      : null;

  const step1Valid =
    !podNameError &&
    (activeMode === "curated"
      ? Boolean(selectedTemplate)
      : customImage.trim().length > 0);

  const step2Valid = !restorePathError && !sshKeyError;

  function addCustomPort() {
    const parsed = parsePortList(portInput);
    if (parsed.length === 0) {
      toast.error("Enter a valid port number (1–65535)");
      return;
    }
    setCustomPortList((prev) => Array.from(new Set([...prev, ...parsed])));
    setPortInput("");
  }

  function removeCustomPort(port: number) {
    setCustomPortList((prev) => prev.filter((p) => p !== port));
  }

  function addEnvRow() {
    setEnvRows((prev) => [
      ...prev,
      {
        id: Math.random().toString(36).slice(2, 10),
        key: "",
        value: "",
        secret: false,
      },
    ]);
  }

  function toggleBulkEnv() {
    if (!bulkEnvMode) {
      setBulkEnvText(
        envRows
          .filter((r) => r.key.trim())
          .map((r) => `${r.key.trim()}=${r.value}`)
          .join("\n")
      );
      setBulkEnvMode(true);
    } else {
      setEnvRows(parseBulkEnv(bulkEnvText));
      setBulkEnvMode(false);
    }
  }

  function goToStep(target: WizardStep) {
    if (launching) return;
    if (target > 1 && !step1Valid) {
      toast.error(
        podNameError ||
          (mode === "curated"
            ? "Select a template to continue"
            : "Enter a Docker image to continue")
      );
      return;
    }
    if (target > 2 && !step2Valid) {
      toast.error(
        sshKeyError || restorePathError || "Fix validation errors to continue"
      );
      return;
    }
    setStep(target);
  }

  async function handleLaunch() {
    if (!node) return;
    if (!user) {
      router.push("/login");
      return;
    }
    if (!step1Valid || !step2Valid) {
      toast.error("Please resolve configuration errors before launching.");
      return;
    }

    setLaunching(true);
    setLaunchStage(0);

    const stageTimer1 = window.setTimeout(() => setLaunchStage(1), 500);
    const stageTimer2 = window.setTimeout(() => setLaunchStage(2), 1400);

    try {
      const curatedPorts = parsePortList(selectedTemplate?.default_ports || "");
      const envVars = buildEnvRecord();

      const payload =
        activeMode === "curated"
          ? {
              executorId: node.id,
              podName: podNameTrimmed,
              gpuCount,
              sshKeyIds: selectedKeyIds,
              enableJupyter,
              volumeId: selectedVolumeId || undefined,
              enableVolumeEncryption: selectedVolumeId
                ? enableVolumeEncryption
                : false,
              enableBackups,
              backupId: selectedBackupId || undefined,
              restorePath: selectedBackupId ? restorePath.trim() || "/root" : undefined,
              templateSlug: selectedTemplate?.slug,
              templateName: selectedTemplate?.name,
              customPorts: curatedPorts.length > 0 ? curatedPorts : undefined,
            }
          : {
              executorId: node.id,
              podName: podNameTrimmed,
              gpuCount,
              sshKeyIds: selectedKeyIds,
              enableJupyter,
              volumeId: selectedVolumeId || undefined,
              enableVolumeEncryption: selectedVolumeId
                ? enableVolumeEncryption
                : false,
              enableBackups,
              backupId: selectedBackupId || undefined,
              restorePath: selectedBackupId ? restorePath.trim() || "/root" : undefined,
              customDockerImage: customImage.trim(),
              customEnvVars: Object.keys(envVars).length > 0 ? envVars : undefined,
              customPorts:
                customPortList.length > 0 ? customPortList : [22, 8888],
              startupCommands: startupCommands.trim() || undefined,
              templateName: customImage.trim(),
            };

      const res = await authFetch("/api/pods", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        pod?: { $id?: string };
        appAuthToken?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to launch pod");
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

      toast.success(`Pod "${podNameTrimmed}" is provisioning!`);
      await refreshProfile();
      onClose();
      router.push(
        data.appAuthToken && data.pod?.$id ? `/pods/${data.pod.$id}` : "/pods"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Launch failed");
      setLaunching(false);
      setLaunchStage(0);
    } finally {
      window.clearTimeout(stageTimer1);
      window.clearTimeout(stageTimer2);
    }
  }

  const activePorts =
    activeMode === "curated"
      ? parsePortList(selectedTemplate?.default_ports || "22,8888")
      : customPortList;
  const activeEnvCount = Object.keys(buildEnvRecord()).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-6 animate-in fade-in-0 duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !launching) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="deploy-wizard-title"
        className="w-full max-w-5xl h-[88vh] sm:h-[min(86vh,695px)] rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* Top Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-zinc-800/90 bg-zinc-900/40 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Cpu className="h-5 w-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="deploy-wizard-title"
                  className="text-base sm:text-lg font-semibold text-white truncate"
                >
                  Deploy {gpuCount}x {node.gpuModel}
                </h2>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="inline-flex items-center gap-1">
                  <Globe className="h-3 w-3" />
                  {node.city ? `${node.city}, ${node.country}` : node.country}
                </span>
                <span>•</span>
                <span className="font-mono">{totalVramGb} GB VRAM</span>
                <span>•</span>
                <span className="font-mono">
                  {node.cpuCount} vCPU • {node.ramGb} GB RAM •{" "}
                  {Math.round(node.diskFreeGb)} GB NVMe
                </span>
                <span
                  className="h-3.5 w-px bg-zinc-700/80 mx-0.5"
                  aria-hidden="true"
                />
                <span className="font-mono text-zinc-300">
                  {node.interconnect ? node.interconnect.toUpperCase() : "PCIe"}
                </span>
                {node.cudaDriver && (
                  <>
                    <span>•</span>
                    <span className="font-mono text-zinc-300">
                      CUDA {node.cudaDriver}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={launching}
              aria-label="Close deploy wizard"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 3-Step Horizontal Stepper */}
        <div className="px-5 sm:px-6 py-3 border-b border-zinc-800/80 bg-zinc-950/90">
          <nav aria-label="Deployment steps" className="grid grid-cols-3 gap-2 sm:gap-4">
            {STEPS.map((s) => {
              const isActive = step === s.id;
              const isCompleted = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={launching}
                  onClick={() => goToStep(s.id)}
                  className={`group flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer disabled:cursor-not-allowed ${
                    isActive
                      ? "border-emerald-500/60 bg-emerald-500/10"
                      : isCompleted
                        ? "border-zinc-800 bg-zinc-900/60 hover:border-emerald-500/40"
                        : "border-zinc-800/70 bg-zinc-900/20 hover:border-zinc-700"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                      isCompleted
                        ? "bg-emerald-500 text-zinc-950"
                        : isActive
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/60"
                          : "bg-zinc-800 text-zinc-400 border border-zinc-700"
                    }`}
                  >
                    {isCompleted ? <Check className="h-3.5 w-3.5" /> : s.id}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={`text-xs sm:text-sm font-semibold truncate ${
                        isActive || isCompleted ? "text-white" : "text-zinc-400"
                      }`}
                    >
                      <span className="sm:hidden">{s.shortLabel}</span>
                      <span className="hidden sm:inline">{s.label}</span>
                    </div>
                    <div className="hidden md:block text-[11px] text-zinc-500 truncate">
                      {s.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 [scrollbar-gutter:stable]">
          {/* ================================================================
              STEP 1: HARDWARE & TEMPLATE
             ================================================================ */}
          {step === 1 && (
            <div className="space-y-4 animate-in fade-in-0 duration-150">
              {/* Row 1: Pod Name & GPU Count */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Pod Name */}
                <div className="lg:col-span-5 space-y-1.5">
                  <Label htmlFor="wizardPodName">Pod Name</Label>
                  <div className="flex gap-2">
                    <Input
                      id="wizardPodName"
                      value={podName}
                      onChange={(e) => setPodName(e.target.value)}
                      placeholder="h100-training-01"
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="Generate random pod name"
                      onClick={() => setPodName(generatePodName(node.gpuModel))}
                    >
                      <Dices className="h-4 w-4" />
                    </Button>
                  </div>
                  {podNameError ? (
                    <p className="text-[11px] text-red-400">{podNameError}</p>
                  ) : (
                    <p className="text-[11px] text-zinc-500">
                      Letters, numbers, dots, hyphens, or underscores.
                    </p>
                  )}
                </div>

                {/* GPU Count Segmented Pills */}
                <div className="lg:col-span-7 space-y-1.5">
                  <Label>GPU Allocation</Label>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    {gpuOptions.map((cnt) => {
                      const active = gpuCount === cnt;
                      const totalForCnt = node.retailPricePerGpuHr * cnt;
                      return (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setGpuCount(cnt)}
                          className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-xs transition-all cursor-pointer ${
                            active
                              ? "border-emerald-500/70 bg-emerald-500/15 ring-1 ring-emerald-500/30"
                              : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                          }`}
                        >
                          <span
                            className={`font-mono font-bold ${
                              active ? "text-emerald-300" : "text-white"
                            }`}
                          >
                            {cnt}x GPU
                          </span>
                          <span className="text-zinc-600">•</span>
                          <span className="font-mono text-zinc-400 tabular-nums">
                            {cnt * node.vramPerGpuGb} GB VRAM
                          </span>
                          <span className="text-zinc-600">•</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              active ? "text-emerald-300" : "text-zinc-200"
                            }`}
                          >
                            {formatUsd(totalForCnt)}/hr
                          </span>
                        </button>
                      );
                    })}
                    {gpuCount > 1 && (
                      <span className="text-xs text-zinc-400 font-mono tabular-nums whitespace-nowrap">
                        {gpuCount} GPUs × {formatUsd(node.retailPricePerGpuHr)}/GPU ={" "}
                        <span className="font-semibold text-emerald-400">
                          {formatUsd(retailHr)}/hr
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Runtime Environment Selector */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Runtime Environment
                    </h3>
                    <p className="text-xs text-zinc-400">
                      {CUSTOM_DOCKER_ENABLED
                        ? "Pick a pre-configured 1-click template or bring your own Docker image."
                        : "Pick a pre-configured 1-click template with full root SSH access."}
                    </p>
                  </div>

                  {/* Mode Switcher */}
                  {CUSTOM_DOCKER_ENABLED && (
                    <div className="inline-grid grid-cols-2 gap-1 rounded-xl bg-zinc-900 p-1 border border-zinc-800 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setMode("curated")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          activeMode === "curated"
                            ? "bg-zinc-800 text-white shadow-sm"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                        Curated Templates
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode("custom")}
                        className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          activeMode === "custom"
                            ? "bg-zinc-800 text-white shadow-sm"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        <Container className="h-3.5 w-3.5 text-cyan-400" />
                        Custom Docker
                      </button>
                    </div>
                  )}
                </div>

                {activeMode === "curated" ? (
                  <div className="space-y-3">
                    {/* Category Filter Pills + Deploy Apps Redirect */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: "all", label: "All Images" },
                            { id: "base", label: "Base Image" },
                            { id: "notebook", label: "Notebook" },
                          ] as const
                        ).map((cat) => {
                          const count =
                            cat.id === "all"
                              ? computeTemplates.length
                              : computeTemplates.filter((t) => t.category === cat.id).length;
                          if (cat.id !== "all" && count === 0) return null;
                          const active = templateCategory === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setTemplateCategory(cat.id)}
                              className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                                active
                                  ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300"
                                  : "bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700"
                              }`}
                            >
                              {cat.label}
                              <span className="ml-1.5 text-[10px] opacity-70">
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <Link
                        href="/apps"
                        onClick={onClose}
                        className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Looking for 1-Click AI Apps? Go to Deploy Apps →
                      </Link>
                    </div>

                    {/* Compact Visual Template Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {filteredTemplates.map((tpl) => {
                        const selected = tpl.$id === selectedTemplateId;
                        const ports = parsePortList(tpl.default_ports || "");
                        return (
                          <button
                            key={tpl.$id}
                            type="button"
                            onClick={() => setSelectedTemplateId(tpl.$id)}
                            className={`text-left rounded-xl border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                              selected
                                ? "border-emerald-500/70 bg-emerald-500/10 ring-1 ring-emerald-500/25"
                                : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/70"
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                      selected
                                        ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                                        : "border-zinc-700 bg-zinc-950"
                                    }`}
                                  >
                                    {selected && <Check className="h-2.5 w-2.5" />}
                                  </span>
                                  <span className="text-xs font-semibold text-white truncate">
                                    {tpl.name}
                                  </span>
                                </div>
                                <Badge
                                  variant={
                                    tpl.category === "ai_app" ? "cyan" : "default"
                                  }
                                  className="shrink-0 text-[10px] px-1.5 py-0"
                                >
                                  {tpl.category === "ai_app"
                                    ? "1-Click"
                                    : tpl.category}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-zinc-400 leading-snug pl-6 line-clamp-2">
                                {tpl.description}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1 pl-6">
                              {ports.map((p) => (
                                <span
                                  key={p}
                                  className="rounded-md bg-zinc-950/90 border border-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                                >
                                  :{p}
                                  {PORT_HINTS[p] ? ` ${PORT_HINTS[p]}` : ""}
                                </span>
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* Custom Docker Configurator */
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5 space-y-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="wizardCustomImage">
                          Docker Image (repo:tag)
                        </Label>
                        <Input
                          id="wizardCustomImage"
                          value={customImage}
                          onChange={(e) => setCustomImage(e.target.value)}
                          placeholder="vllm/vllm-openai:latest"
                          className="font-mono text-xs"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="wizardStartupCmd">
                          Startup Command (optional)
                        </Label>
                        <Input
                          id="wizardStartupCmd"
                          value={startupCommands}
                          onChange={(e) => setStartupCommands(e.target.value)}
                          placeholder="python -m vllm.entrypoints.openai.api_server"
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Exposed Ports Chip Builder */}
                    <div className="space-y-2">
                      <Label>Exposed Ports</Label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {customPortList.map((port) => (
                          <span
                            key={port}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 font-mono text-xs text-cyan-300"
                          >
                            {port}
                            {PORT_HINTS[port] && (
                              <span className="text-[10px] text-cyan-400/75">
                                {PORT_HINTS[port]}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => removeCustomPort(port)}
                              aria-label={`Remove port ${port}`}
                              className="hover:text-white cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={portInput}
                            onChange={(e) => setPortInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addCustomPort();
                              }
                            }}
                            placeholder="Add port (e.g. 8000)"
                            className="h-7 w-40 font-mono text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={addCustomPort}
                            className="h-7 px-2.5"
                          >
                            <Plus className="h-3 w-3" />
                            Add
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* Interactive Environment Variables Editor */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label>Environment Variables</Label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={toggleBulkEnv}
                            className="text-xs text-cyan-400 hover:underline cursor-pointer"
                          >
                            {bulkEnvMode ? "Switch to Key/Value Rows" : "Bulk Paste .env"}
                          </button>
                          {!bulkEnvMode && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={addEnvRow}
                              className="h-7 px-2.5 text-xs"
                            >
                              <Plus className="h-3 w-3" />
                              Add Variable
                            </Button>
                          )}
                        </div>
                      </div>

                      {bulkEnvMode ? (
                        <Textarea
                          value={bulkEnvText}
                          onChange={(e) => setBulkEnvText(e.target.value)}
                          placeholder={
                            "HF_TOKEN=hf_...\nMODEL_NAME=meta-llama/Llama-3.1-8B-Instruct"
                          }
                          className="font-mono text-xs min-h-[100px]"
                        />
                      ) : envRows.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-3 text-xs text-zinc-500 flex items-center justify-between">
                          <span>No environment variables configured.</span>
                          <button
                            type="button"
                            onClick={addEnvRow}
                            className="text-emerald-400 hover:underline font-medium cursor-pointer"
                          >
                            + Add first variable
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {envRows.map((row) => (
                            <div
                              key={row.id}
                              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                            >
                              <Input
                                value={row.key}
                                onChange={(e) =>
                                  setEnvRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? { ...r, key: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                placeholder="KEY (e.g. HF_TOKEN)"
                                className="sm:col-span-5 font-mono text-xs h-8"
                              />
                              <div className="sm:col-span-6 relative">
                                <Input
                                  type={row.secret ? "password" : "text"}
                                  value={row.value}
                                  onChange={(e) =>
                                    setEnvRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, value: e.target.value }
                                          : r
                                      )
                                    )
                                  }
                                  placeholder="value"
                                  className="font-mono text-xs h-8 pr-8"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEnvRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? { ...r, secret: !r.secret }
                                          : r
                                      )
                                    )
                                  }
                                  aria-label="Toggle secret visibility"
                                  className="absolute right-2 top-1.5 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                                >
                                  {row.secret ? (
                                    <EyeOff className="h-4 w-4" />
                                  ) : (
                                    <Eye className="h-4 w-4" />
                                  )}
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setEnvRows((prev) =>
                                    prev.filter((r) => r.id !== row.id)
                                  )
                                }
                                aria-label="Remove variable"
                                className="sm:col-span-1 flex items-center justify-center h-8 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================================================================
              STEP 2: ACCESS, STORAGE & BACKUPS
             ================================================================ */}
          {step === 2 && (
            <div className="space-y-6 animate-in fade-in-0 duration-150">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* SSH Keys Card */}
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-sm font-semibold text-white">
                        SSH Public Keys
                      </h3>
                    </div>
                    <Link
                      href="/ssh-keys"
                      className="text-xs text-emerald-400 hover:underline"
                    >
                      Manage Keys
                    </Link>
                  </div>

                  {!user ? (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400">
                      Sign in on the final step to attach your saved SSH keys.
                    </div>
                  ) : sshKeys.length === 0 ? (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200 leading-relaxed">
                      At least one SSH key is required to deploy a pod.{" "}
                      <Link href="/ssh-keys" className="underline font-medium">
                        Add an SSH key
                      </Link>{" "}
                      to your account first.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="wizardSshKeySelect">
                        SSH Key <span className="text-red-400">*</span>
                      </Label>
                      <Select
                        id="wizardSshKeySelect"
                        value={selectedKeyIds[0] || ""}
                        onChange={(e) =>
                          setSelectedKeyIds(
                            e.target.value ? [e.target.value] : []
                          )
                        }
                      >
                        <option value="" disabled>
                          Select an SSH key...
                        </option>
                        {sshKeys.map((k) => (
                          <option key={k.$id} value={k.$id}>
                            {k.name}
                          </option>
                        ))}
                      </Select>
                      {selectedKeyIds.length === 0 && (
                        <p className="text-[11px] text-red-400">
                          Select an SSH key to deploy this pod.
                        </p>
                      )}
                    </div>
                  )}

                  {/* JupyterLab Toggle */}
                  <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        JupyterLab Web Endpoint
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        Expose an authenticated browser notebook on launch.
                      </p>
                    </div>
                    <SwitchToggle
                      checked={enableJupyter}
                      onChange={setEnableJupyter}
                    />
                  </div>
                </div>

                {/* Persistent Volume Card */}
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <HardDrive className="h-4 w-4 text-cyan-400" />
                      <h3 className="text-sm font-semibold text-white">
                        Persistent Volume
                      </h3>
                    </div>
                    <Link
                      href="/volumes"
                      className="text-xs text-emerald-400 hover:underline"
                    >
                      Manage Volumes
                    </Link>
                  </div>

                  {!user ? (
                    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400">
                      Sign in to mount persistent network storage across pod restarts.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="wizardVolumeSelect">
                          Attach Storage Volume (optional)
                        </Label>
                        <Select
                          id="wizardVolumeSelect"
                          value={selectedVolumeId}
                          onChange={(e) => setSelectedVolumeId(e.target.value)}
                        >
                          <option value="">
                            None (ephemeral local NVMe only —{" "}
                            {Math.round(node.diskFreeGb)} GB free)
                          </option>
                          {volumes.map((v) => (
                            <option key={v.$id} value={v.$id}>
                              {v.name} ({v.current_size_gb.toFixed(2)} GB used)
                            </option>
                          ))}
                        </Select>
                      </div>

                      {selectedVolumeId && (
                        <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <Lock className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                            <div>
                              <div className="text-xs font-medium text-white">
                                Volume Encryption
                              </div>
                              <p className="text-[11px] text-zinc-500">
                                Encrypt data at rest on the mounted volume.
                              </p>
                            </div>
                          </div>
                          <SwitchToggle
                            checked={enableVolumeEncryption}
                            onChange={setEnableVolumeEncryption}
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Backups & Restore Card */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ArchiveRestore className="h-4 w-4 text-violet-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Backups &amp; Snapshot Restore
                      </h3>
                      <p className="text-xs text-zinc-400">
                        Optionally restore a previous checkpoint or schedule automated S3 backups.
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/backups"
                    className="text-xs text-emerald-400 hover:underline shrink-0"
                  >
                    View Backups
                  </Link>
                </div>

                {!user ? (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-400">
                    Sign in to restore snapshots or enable automated scheduled backups.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="wizardBackupSelect">
                          Restore from Snapshot (optional)
                        </Label>
                        <Select
                          id="wizardBackupSelect"
                          value={selectedBackupId}
                          onChange={(e) => setSelectedBackupId(e.target.value)}
                        >
                          <option value="">Start fresh (no restore)</option>
                          {backups.map((b) => (
                            <option key={b.$id} value={b.$id}>
                              {b.name} ({b.pod_name} • {b.backup_path})
                            </option>
                          ))}
                        </Select>
                      </div>

                      {selectedBackupId && (
                        <div className="space-y-1">
                          <Label htmlFor="wizardRestorePath">
                            Restore Path (inside /root)
                          </Label>
                          <Input
                            id="wizardRestorePath"
                            value={restorePath}
                            onChange={(e) => setRestorePath(e.target.value)}
                            placeholder="/root"
                            className="font-mono text-xs"
                          />
                          {restorePathError && (
                            <p className="text-[11px] text-red-400">
                              {restorePathError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 flex items-center justify-between gap-3 md:mt-5">
                      <div>
                        <div className="text-xs font-semibold text-white">
                          Automated Scheduled Backups
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">
                          Periodically snapshot <code className="font-mono">/root</code> to S3 storage (billed separately).
                        </p>
                      </div>
                      <SwitchToggle
                        checked={enableBackups}
                        onChange={setEnableBackups}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================================================================
              STEP 3: REVIEW & LAUNCH
             ================================================================ */}
          {step === 3 && (
            <div className="space-y-5 animate-in fade-in-0 duration-150">
              {launching ? (
                /* Provisioning Progress View */
                <div className="py-10 max-w-md mx-auto text-center space-y-6">
                  <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center mx-auto">
                    <Loader2 className="h-7 w-7 text-emerald-400 animate-spin" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-white">
                      Provisioning {podNameTrimmed}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1">
                      Reserving {gpuCount}x {node.gpuModel} ({totalVramGb} GB VRAM) in{" "}
                      {node.city || node.country}…
                    </p>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-left space-y-3">
                    {[
                      "Validating wallet buffer & workload compliance",
                      "Allocating dedicated Secure-tier GPU node",
                      "Pulling container & initializing endpoints",
                    ].map((label, idx) => {
                      const done = launchStage > idx;
                      const current = launchStage === idx;
                      return (
                        <div
                          key={label}
                          className="flex items-center gap-3 text-xs"
                        >
                          {done ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                          ) : current ? (
                            <Loader2 className="h-4 w-4 text-emerald-400 animate-spin shrink-0" />
                          ) : (
                            <span className="h-4 w-4 rounded-full border border-zinc-700 shrink-0" />
                          )}
                          <span
                            className={
                              done || current ? "text-white" : "text-zinc-500"
                            }
                          >
                            {label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Configuration Summary Cards */}
                  <div className="lg:col-span-7 space-y-3">
                    {/* Compute Summary */}
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                          <Server className="h-3.5 w-3.5 text-emerald-400" />
                          Compute &amp; Identity
                        </div>
                        <button
                          type="button"
                          onClick={() => setStep(1)}
                          className="text-xs text-emerald-400 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-zinc-500">Pod Name</div>
                          <div className="font-mono font-medium text-white mt-0.5 truncate">
                            {podNameTrimmed}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">GPU Allocation</div>
                          <div className="font-mono font-medium text-white mt-0.5">
                            {gpuCount}x {node.gpuModel} ({totalVramGb} GB VRAM)
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Host Resources</div>
                          <div className="font-mono text-zinc-300 mt-0.5">
                            {node.cpuCount} vCPU • {node.ramGb} GB RAM •{" "}
                            {Math.round(node.diskFreeGb)} GB NVMe
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Region</div>
                          <div className="text-zinc-300 mt-0.5">
                            {node.city
                              ? `${node.city}, ${node.country}`
                              : node.country}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Runtime Summary */}
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                          <Layers className="h-3.5 w-3.5 text-cyan-400" />
                          Runtime Environment
                        </div>
                        <button
                          type="button"
                          onClick={() => setStep(1)}
                          className="text-xs text-emerald-400 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-500">
                            {mode === "curated" ? "Template" : "Docker Image"}
                          </span>
                          <span className="font-mono font-medium text-white truncate">
                            {mode === "curated"
                              ? selectedTemplate?.name || "None"
                              : customImage.trim()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-500">Exposed Ports</span>
                          <div className="flex flex-wrap justify-end gap-1">
                            {activePorts.map((p) => (
                              <span
                                key={p}
                                className="rounded bg-zinc-950 border border-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300"
                              >
                                {p}
                              </span>
                            ))}
                          </div>
                        </div>
                        {mode === "custom" && activeEnvCount > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-zinc-500">
                              Environment Variables
                            </span>
                            <span className="font-mono text-zinc-300">
                              {activeEnvCount} configured
                            </span>
                          </div>
                        )}
                        {mode === "custom" && startupCommands.trim() && (
                          <div className="pt-1">
                            <div className="text-zinc-500 mb-1 flex items-center gap-1">
                              <Terminal className="h-3 w-3" /> Startup Command
                            </div>
                            <code className="block rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 truncate">
                              {startupCommands.trim()}
                            </code>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Access & Storage Summary */}
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                          <HardDrive className="h-3.5 w-3.5 text-violet-400" />
                          Access, Storage &amp; Backups
                        </div>
                        <button
                          type="button"
                          onClick={() => setStep(2)}
                          className="text-xs text-emerald-400 hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-zinc-500">SSH Access</div>
                          <div className="text-zinc-200 mt-0.5">
                            {selectedKeyIds.length > 0
                              ? `${selectedKeyIds.length} key${selectedKeyIds.length > 1 ? "s" : ""} attached`
                              : "Web-only mode"}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">JupyterLab</div>
                          <div className="text-zinc-200 mt-0.5">
                            {enableJupyter ? "Enabled on launch" : "Disabled"}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Persistent Volume</div>
                          <div className="text-zinc-200 mt-0.5 truncate">
                            {selectedVolume
                              ? `${selectedVolume.name}${enableVolumeEncryption ? " (Encrypted)" : ""}`
                              : "Ephemeral NVMe only"}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">Backups</div>
                          <div className="text-zinc-200 mt-0.5 truncate">
                            {selectedBackup
                              ? `Restore: ${selectedBackup.name}`
                              : enableBackups
                                ? "Scheduled backups on"
                                : "Fresh launch"}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right: Cost & Credit Runway Panel */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                          Cost Breakdown
                        </span>
                        <Badge variant="emerald">Per-Second Billing</Badge>
                      </div>

                      <div className="space-y-2.5 text-xs">
                        <div className="flex justify-between text-zinc-400">
                          <span>Unit rate (1x {node.gpuModel})</span>
                          <span className="font-mono text-zinc-300 tabular-nums">
                            {formatUsd(node.retailPricePerGpuHr)} / GPU / hr
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between pt-1.5 border-t border-zinc-800/80">
                          <div>
                            <div className="text-zinc-200 font-medium">
                              Total ({gpuCount}x {node.gpuModel})
                            </div>
                            {gpuCount > 1 && (
                              <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                                {gpuCount} GPUs × {formatUsd(node.retailPricePerGpuHr)}/hr
                              </div>
                            )}
                          </div>
                          <span className="font-mono text-base font-bold text-white tabular-nums">
                            {formatUsd(retailHr)}
                            <span className="text-xs font-normal text-zinc-400">
                              {" "}
                              / hr
                            </span>
                          </span>
                        </div>
                        <div className="flex justify-between text-zinc-400">
                          <span>Estimated 24h runtime</span>
                          <span className="font-mono text-zinc-300 tabular-nums">
                            {formatUsd(retailDay)} / day
                          </span>
                        </div>
                        <div className="flex justify-between text-zinc-400">
                          <span>Min. 30-min launch buffer</span>
                          <span className="font-mono text-zinc-300 tabular-nums">
                            {formatMicroUsd(minBufferMicro)}
                          </span>
                        </div>
                      </div>

                      {/* Wallet Runway */}
                      {user ? (
                        <div className="pt-3.5 border-t border-zinc-800 space-y-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Wallet className="h-3.5 w-3.5" />
                              Wallet Balance
                            </span>
                            <span
                              className={`font-mono font-bold tabular-nums ${
                                hasEnoughCredits
                                  ? "text-emerald-400"
                                  : "text-red-400"
                              }`}
                            >
                              {formatMicroUsd(user.balanceMicroUsd)}
                            </span>
                          </div>

                          {/* Runway Progress Bar */}
                          <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                hasEnoughCredits
                                  ? "bg-emerald-500"
                                  : "bg-red-500"
                              }`}
                              style={{
                                width: `${Math.max(hasEnoughCredits ? 12 : 6, runwayPercent)}%`,
                              }}
                            />
                          </div>

                          {hasEnoughCredits ? (
                            <p className="text-[11px] text-emerald-300/90">
                              Your balance covers{" "}
                              <span className="font-mono font-semibold">
                                {formatRunwayHours(
                                  user.balanceMicroUsd,
                                  retailHr
                                )}
                              </span>{" "}
                              at this rate.
                            </p>
                          ) : (
                            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 space-y-2">
                              <p className="text-xs text-red-300 leading-relaxed">
                                Add at least{" "}
                                <span className="font-mono font-semibold">
                                  {formatMicroUsd(shortfallMicro)}
                                </span>{" "}
                                to meet the 30-min launch buffer.
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                className="w-full"
                                onClick={() =>
                                  openTopUpModal({
                                    minRecommendedMicroUsd: shortfallMicro,
                                    reason: `Add at least ${formatMicroUsd(
                                      shortfallMicro
                                    )} to deploy ${gpuCount}x ${node.gpuModel}.`,
                                  })
                                }
                              >
                                <Wallet className="h-3.5 w-3.5" />
                                Top Up Credits
                              </Button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="pt-3.5 border-t border-zinc-800 text-xs text-zinc-400">
                          Sign in to verify your wallet balance and launch this
                          pod.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Persistent quota warning banner (visible across all steps right above footer actions) */}
        {user && isAtPodQuota && (
          <div className="px-5 sm:px-6 py-2.5 border-t border-amber-500/30 bg-amber-500/10 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              Concurrent pod limit reached ({user.activePodCount} /{" "}
              {maxConcurrentPods} active). Terminate an existing pod or contact
              support to raise your quota.
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <Link
                href="/pods"
                onClick={onClose}
                className="underline font-medium text-amber-100 hover:text-white"
              >
                Manage Pods
              </Link>
              <Link
                href="/tickets?new=1&category=quota_increase"
                onClick={onClose}
                className="underline font-medium text-amber-100 hover:text-white"
              >
                Request Increase
              </Link>
            </div>
          </div>
        )}

        {/* Persistent Footer Bar */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-zinc-800/90 bg-zinc-900/40 flex items-center justify-end gap-2.5">
          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            {step === 1 ? (
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={launching}
              >
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as WizardStep) : s))}
                disabled={launching}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Button>
            )}

            {step < 3 ? (
              <Button
                type="button"
                onClick={() => goToStep((step + 1) as WizardStep)}
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : user && isAtPodQuota ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  onClose();
                  router.push("/pods");
                }}
              >
                Manage Active Pods
              </Button>
            ) : user && !hasEnoughCredits ? (
              <Button
                type="button"
                onClick={() =>
                  openTopUpModal({
                    minRecommendedMicroUsd: shortfallMicro,
                    reason: `Add at least ${formatMicroUsd(
                      shortfallMicro
                    )} to deploy ${gpuCount}x ${node.gpuModel}.`,
                  })
                }
              >
                <Wallet className="h-4 w-4" />
                Top Up Credits
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => void handleLaunch()}
                disabled={launching}
                className="min-w-[140px]"
              >
                {launching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Deploying...
                  </>
                ) : (
                  <>
                    <Rocket className="h-4 w-4" />
                    {!user ? "Sign in to Deploy" : "Launch Pod"}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
