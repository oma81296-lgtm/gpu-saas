"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  Check,
  Clock,
  Cpu,
  DollarSign,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  User,
  X,
} from "lucide-react";
import type {
  GpuAccessRequestDoc,
  GpuAccessRequestStatus,
} from "@/lib/appwrite/config";
import { RESTRICTED_GPU_MODELS } from "@/lib/gpu-access";
import { useAuth } from "@/components/auth-provider";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

interface AdminGpuRequestsPanelProps {
  onPendingCountChange?: (count: number) => void;
}

type StatusFilter = "all" | GpuAccessRequestStatus;

export function AdminGpuRequestsPanel({
  onPendingCountChange,
}: AdminGpuRequestsPanelProps) {
  const { authFetch, refreshProfile } = useAuth();
  const [requests, setRequests] = useState<GpuAccessRequestDoc[]>([]);
  const [counts, setCounts] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
    total: 0,
  });
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  const fetchRequestsData = useCallback(
    async (statusFilter: StatusFilter) => {
      const qs = statusFilter === "all" ? "" : `?status=${statusFilter}`;
      const res = await authFetch(`/api/admin/gpu-requests${qs}`);
      const data = (await res.json().catch(() => ({}))) as {
        requests?: GpuAccessRequestDoc[];
        counts?: {
          pending: number;
          approved: number;
          rejected: number;
          total: number;
        };
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to load GPU access requests");
      }
      return data;
    },
    [authFetch]
  );

  const loadRequests = useCallback(
    async (statusFilter: StatusFilter, silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);

      try {
        const data = await fetchRequestsData(statusFilter);
        setRequests(data.requests || []);
        if (data.counts) {
          setCounts(data.counts);
          onPendingCountChange?.(data.counts.pending);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to load GPU requests"
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fetchRequestsData, onPendingCountChange]
  );

  useEffect(() => {
    let cancelled = false;
    fetchRequestsData(filter)
      .then((data) => {
        if (cancelled) return;
        setRequests(data.requests || []);
        if (data.counts) {
          setCounts(data.counts);
          onPendingCountChange?.(data.counts.pending);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        toast.error(
          err instanceof Error ? err.message : "Failed to load GPU requests"
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filter, fetchRequestsData, onPendingCountChange]);

  async function handleReview(
    reqDoc: GpuAccessRequestDoc,
    nextStatus: "approved" | "rejected"
  ) {
    setProcessingId(reqDoc.$id);
    try {
      const adminNote = (noteDrafts[reqDoc.$id] ?? reqDoc.admin_note ?? "").trim();
      const res = await authFetch(`/api/admin/gpu-requests/${reqDoc.$id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: nextStatus,
          adminNote: adminNote || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        request?: GpuAccessRequestDoc;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to update request");
      }

      toast.success(
        nextStatus === "approved"
          ? `Approved ${reqDoc.gpu_model} access for ${reqDoc.user_email || reqDoc.user_id}`
          : `Rejected ${reqDoc.gpu_model} request for ${reqDoc.user_email || reqDoc.user_id}`
      );
      void refreshProfile();
      await loadRequests(filter, true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Restricted Models Banner */}
      <Card className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">
              Restricted GPU Access Requests
            </h2>
          </div>
          <p className="text-xs text-zinc-400">
            Users must request and receive admin approval before deploying:{" "}
            {RESTRICTED_GPU_MODELS.map((m, idx) => (
              <React.Fragment key={m}>
                <span className="font-mono text-amber-300">{m}</span>
                {idx < RESTRICTED_GPU_MODELS.length - 1 ? ", " : ""}
              </React.Fragment>
            ))}
            .
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadRequests(filter, true)}
          disabled={refreshing}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </Card>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["pending", "Pending", counts.pending],
            ["approved", "Approved", counts.approved],
            ["rejected", "Rejected", counts.rejected],
            ["all", "All", counts.total],
          ] as const
        ).map(([key, label, count]) => (
          <Button
            key={key}
            size="sm"
            variant={filter === key ? "default" : "secondary"}
            onClick={() => {
              if (filter !== key) {
                setLoading(true);
                setFilter(key);
              }
            }}
          >
            {label}
            <span className="ml-1 rounded-full bg-zinc-950/40 px-1.5 py-0.5 font-mono text-[10px]">
              {count}
            </span>
          </Button>
        ))}
      </div>

      {/* Request List */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="p-5 space-y-3">
              <Skeleton className="h-4 w-56 bg-zinc-800/80" />
              <Skeleton className="h-12 w-full bg-zinc-800/80" />
              <Skeleton className="h-8 w-44 bg-zinc-800/80" />
            </Card>
          ))}
        </div>
      ) : requests.length === 0 ? (
        <Card className="p-10 text-center space-y-1.5">
          <p className="text-sm font-medium text-zinc-300">
            No {filter === "all" ? "" : `${filter} `}GPU access requests
          </p>
          <p className="text-xs text-zinc-500">
            Requests submitted by users for restricted GPU models will appear here.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {requests.map((reqDoc) => {
            const isBusy = processingId === reqDoc.$id;
            const noteValue =
              noteDrafts[reqDoc.$id] !== undefined
                ? noteDrafts[reqDoc.$id]
                : reqDoc.admin_note || "";

            return (
              <Card key={reqDoc.$id} className="p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                        <Cpu className="h-4 w-4 text-emerald-400" />
                        {reqDoc.gpu_count}x {reqDoc.gpu_model}
                      </span>
                      {reqDoc.status === "pending" && (
                        <Badge variant="amber">
                          <Clock className="h-3 w-3" />
                          Pending
                        </Badge>
                      )}
                      {reqDoc.status === "approved" && (
                        <Badge variant="emerald">
                          <Check className="h-3 w-3" />
                          Approved
                        </Badge>
                      )}
                      {reqDoc.status === "rejected" && (
                        <Badge variant="red">
                          <X className="h-3 w-3" />
                          Rejected
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3 text-zinc-500" />
                        <span className="text-zinc-200">
                          {reqDoc.user_name || "Unnamed User"}
                        </span>
                        {reqDoc.user_email && (
                          <span className="text-zinc-400">({reqDoc.user_email})</span>
                        )}
                      </span>
                      {reqDoc.node_location && (
                        <span className="inline-flex items-center gap-1">
                          <Globe className="h-3 w-3 text-zinc-500" />
                          {reqDoc.node_location}
                        </span>
                      )}
                      {reqDoc.executor_id && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-400">
                          <Server className="h-3 w-3 text-zinc-500" />
                          {reqDoc.executor_id}
                        </span>
                      )}
                      {reqDoc.organization && (
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3 w-3 text-zinc-500" />
                          {reqDoc.organization}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-zinc-500" />
                        {reqDoc.estimated_duration}
                      </span>
                      {reqDoc.estimated_budget_usd && (
                        <span className="inline-flex items-center gap-1">
                          <DollarSign className="h-3 w-3 text-zinc-500" />
                          {reqDoc.estimated_budget_usd}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-zinc-500 font-mono shrink-0">
                    {new Date(reqDoc.$createdAt).toLocaleString()}
                  </div>
                </div>

                {/* Use case */}
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3 text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
                  {reqDoc.use_case}
                </div>

                {/* Review metadata if already reviewed */}
                {reqDoc.reviewed_at && (
                  <div className="text-[11px] text-zinc-500">
                    Last reviewed by{" "}
                    <span className="text-zinc-300">{reqDoc.reviewed_by || "admin"}</span>{" "}
                    on {new Date(reqDoc.reviewed_at).toLocaleString()}
                  </div>
                )}

                {/* Admin Note + Approve / Reject Actions */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center pt-2 border-t border-zinc-800/80">
                  <Input
                    value={noteValue}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({
                        ...prev,
                        [reqDoc.$id]: e.target.value,
                      }))
                    }
                    placeholder="Optional admin note (shown to user in notification)..."
                    className="flex-1 text-xs"
                    disabled={isBusy}
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    {reqDoc.status !== "approved" && (
                      <Button
                        size="sm"
                        onClick={() => void handleReview(reqDoc, "approved")}
                        disabled={isBusy}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        Approve
                      </Button>
                    )}
                    {reqDoc.status !== "rejected" && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void handleReview(reqDoc, "rejected")}
                        disabled={isBusy}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <X className="h-3.5 w-3.5" />
                        )}
                        {reqDoc.status === "approved" ? "Revoke" : "Reject"}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
