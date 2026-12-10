"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CheckCircle2,
  Clock,
  Cpu,
  Globe,
  Loader2,
  Lock,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import type { GpuAccessRequestDoc } from "@/lib/appwrite/config";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import { formatUsd } from "@/lib/brand";
import { useAuth } from "./auth-provider";
import { Badge, Button, Input, Label, Select, Textarea } from "./ui/primitives";

type PublicGpuRequestDoc = Omit<GpuAccessRequestDoc, "executor_id"> & {
  nodeId?: string | null;
};

export interface GpuRequestModalProps {
  node: PublicMarketplaceGpuNode | null;
  onClose: () => void;
  onSubmitted?: () => void;
}

const DURATION_OPTIONS = [
  "Less than 24 hours",
  "1–7 days",
  "1–4 weeks",
  "1+ month / Ongoing",
] as const;

export function GpuRequestModal({
  node,
  onClose,
  onSubmitted,
}: GpuRequestModalProps) {
  const { user, authFetch, refreshProfile } = useAuth();

  const gpuCount = node?.availableGpuCount || 1;
  const [organization, setOrganization] = useState("");
  const [estimatedDuration, setEstimatedDuration] = useState<string>(
    DURATION_OPTIONS[1]
  );
  const [estimatedBudgetUsd, setEstimatedBudgetUsd] = useState("");
  const [useCase, setUseCase] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedRequest, setSubmittedRequest] =
    useState<PublicGpuRequestDoc | null>(null);
  const [existingRequest, setExistingRequest] =
    useState<PublicGpuRequestDoc | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(Boolean(node && user));

  // Fetch user's existing requests to display pending or previously rejected status for this exact node
  useEffect(() => {
    if (!node || !user) return;
    let cancelled = false;
    authFetch("/api/gpu-requests")
      .then((r) => (r.ok ? r.json() : { requests: [] }))
      .then((data: { requests?: PublicGpuRequestDoc[] }) => {
        if (cancelled) return;
        const matched = (data.requests || []).find(
          (req) => req.nodeId === node.id
        );
        if (matched) {
          setExistingRequest(matched);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingExisting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [node, user, authFetch]);

  // Escape key closes modal
  useEffect(() => {
    if (!node) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [node, submitting, onClose]);

  if (!node) return null;

  const isPending =
    existingRequest?.status === "pending" || submittedRequest?.status === "pending";
  const activeRequest = submittedRequest || existingRequest;
  const wasRejected = existingRequest?.status === "rejected" && !submittedRequest;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!node || !user) return;
    const trimmedUseCase = useCase.trim();
    if (trimmedUseCase.length < 15) {
      toast.error("Please describe your workload/use case (at least 15 characters).");
      return;
    }

    setSubmitting(true);
    try {
      const nodeLocation = node.city
        ? `${node.city}, ${node.country}`
        : node.country || "";
      const res = await authFetch("/api/gpu-requests", {
        method: "POST",
        body: JSON.stringify({
          executorId: node.id,
          nodeLocation: nodeLocation || undefined,
          gpuModel: node.gpuModel,
          gpuCount,
          organization: organization.trim() || undefined,
          estimatedDuration,
          estimatedBudgetUsd: estimatedBudgetUsd.trim() || undefined,
          useCase: trimmedUseCase,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        request?: PublicGpuRequestDoc;
        error?: string;
        details?: string[];
      };

      if (!res.ok) {
        const msg =
          data.details && data.details.length > 0
            ? `${data.error || "Invalid request"}: ${data.details.join(", ")}`
            : data.error || "Failed to submit GPU access request.";
        toast.error(msg);
        if (data.request) {
          setExistingRequest(data.request);
        }
        return;
      }

      if (data.request) {
        setSubmittedRequest(data.request);
      }
      toast.success(`Access request for ${node.gpuModel} submitted for admin approval.`);
      void refreshProfile();
      onSubmitted?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to submit request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gpu-request-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950/95 backdrop-blur px-6 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <h2
                  id="gpu-request-modal-title"
                  className="text-base font-semibold text-white"
                >
                  Request Access — {node.gpuModel}
                </h2>
                <p className="text-xs text-zinc-400">
                  Admin approval is required before deploying this high-tier GPU.
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Selected Node Summary */}
        <div className="px-6 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-3.5">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-4 w-4 text-emerald-400 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-white flex items-center gap-2">
                  <span>
                    {node.availableGpuCount}x {node.gpuModel}
                  </span>
                  <Badge variant="amber">Restricted</Badge>
                </div>
                <div className="text-xs text-zinc-400 flex items-center gap-1.5 mt-0.5">
                  <span>{node.vramPerGpuGb} GB VRAM/GPU</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Globe className="h-3 w-3" />
                    {node.city ? `${node.city}, ${node.country}` : node.country}
                  </span>
                </div>
              </div>
            </div>
            <div className="text-right font-mono">
              <div className="text-sm font-bold text-emerald-400">
                {formatUsd(node.retailPricePerGpuHr)}
              </div>
              <div className="text-[11px] text-zinc-500">per GPU / hr</div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-6">
          {!user ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 text-center space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/15 text-amber-400">
                <Lock className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-white">
                  Sign in to request access
                </h3>
                <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                  Create an account or sign in to submit an access request for{" "}
                  <span className="text-zinc-200 font-medium">{node.gpuModel}</span>.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <Link href="/login?next=/browse">
                  <Button size="sm">Sign In</Button>
                </Link>
                <Link href="/register?next=/browse">
                  <Button variant="secondary" size="sm">
                    Create Account
                  </Button>
                </Link>
              </div>
            </div>
          ) : loadingExisting ? (
            <div className="flex items-center justify-center py-10 text-sm text-zinc-400 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              Checking request status...
            </div>
          ) : isPending && activeRequest ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
                <div className="flex items-center gap-2 text-emerald-300 font-medium text-sm">
                  {submittedRequest ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <Clock className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {submittedRequest
                      ? "Access Request Submitted"
                      : "Access Request Pending Review"}
                  </span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Your request for{" "}
                  <span className="font-semibold text-white">
                    {activeRequest.gpu_count}x {activeRequest.gpu_model}
                  </span>{" "}
                  is currently awaiting admin approval. Once approved, you will receive an
                  in-app notification and the Deploy button will automatically unlock.
                </p>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Status</span>
                  <Badge variant="amber">Pending Approval</Badge>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Submitted</span>
                  <span className="text-zinc-200 font-mono">
                    {new Date(activeRequest.$createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Estimated Duration</span>
                  <span className="text-zinc-200">{activeRequest.estimated_duration}</span>
                </div>
                {activeRequest.organization && (
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Organization</span>
                    <span className="text-zinc-200">{activeRequest.organization}</span>
                  </div>
                )}
                {activeRequest.estimated_budget_usd && (
                  <div className="flex justify-between gap-2">
                    <span className="text-zinc-500">Estimated Budget</span>
                    <span className="text-zinc-200">{activeRequest.estimated_budget_usd}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-zinc-800/80">
                  <div className="text-zinc-500 mb-1">Workload / Use Case</div>
                  <p className="text-zinc-200 whitespace-pre-wrap leading-relaxed">
                    {activeRequest.use_case}
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <Button variant="secondary" size="sm" onClick={onClose}>
                  Close
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {wasRejected && existingRequest && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200 space-y-1">
                  <div className="flex items-center gap-1.5 font-medium text-red-300">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Previous request was not approved
                  </div>
                  {existingRequest.admin_note && (
                    <p className="text-red-200/90">
                      Admin note: {existingRequest.admin_note}
                    </p>
                  )}
                  <p className="text-red-200/75">
                    You may submit a new request with updated details below.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="req-gpu-count">GPU Count (Fixed)</Label>
                  <Input
                    id="req-gpu-count"
                    type="text"
                    readOnly
                    disabled
                    value={`${gpuCount}x ${node.gpuModel}`}
                    className="cursor-not-allowed font-mono text-zinc-300"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="req-duration">Estimated Duration</Label>
                  <Select
                    id="req-duration"
                    value={estimatedDuration}
                    onChange={(e) => setEstimatedDuration(e.target.value)}
                  >
                    {DURATION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="req-org">Company / Organization (optional)</Label>
                  <Input
                    id="req-org"
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    placeholder="e.g. Acme AI Labs"
                    maxLength={255}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="req-budget">Estimated Budget (optional)</Label>
                  <Input
                    id="req-budget"
                    value={estimatedBudgetUsd}
                    onChange={(e) => setEstimatedBudgetUsd(e.target.value)}
                    placeholder="e.g. $1,000 – $5,000"
                    maxLength={128}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="req-use-case">
                  Workload &amp; Use Case <span className="text-red-400">*</span>
                </Label>
                <Textarea
                  id="req-use-case"
                  required
                  minLength={15}
                  maxLength={2000}
                  rows={4}
                  value={useCase}
                  onChange={(e) => setUseCase(e.target.value)}
                  placeholder="Describe your intended workload (e.g. LLM pre-training, fine-tuning, inference benchmarking, model size, framework)..."
                />
                <p className="text-[11px] text-zinc-500">
                  Minimum 15 characters. Your account email ({user.email || user.userId}) will
                  be attached automatically.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800/80">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onClose}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      Submit Request
                    </>
                  )}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
