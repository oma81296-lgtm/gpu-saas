"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Cpu,
  LifeBuoy,
  RefreshCw,
  Search,
  User,
  Wallet,
} from "lucide-react";
import type {
  CreditLedgerDoc,
  PodDoc,
  SupportAttachmentMeta,
  SupportMessageDoc,
  SupportPriority,
  SupportStatus,
  SupportTicketDoc,
  UserProfileDoc,
} from "@/lib/appwrite/config";
import { formatMicroUsd } from "@/lib/brand";
import {
  getCategoryLabel,
  getPriorityMeta,
  getStatusMeta,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
} from "@/lib/support";
import { useAuth } from "@/components/auth-provider";
import { SupportChat } from "@/components/support/support-chat";
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
} from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

interface CustomerContext {
  profile: UserProfileDoc | null;
  relatedPod: PodDoc | null;
  recentPods: PodDoc[];
  recentLedger: CreditLedgerDoc[];
}

function formatShortTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function AdminSupportPanel({
  onUnreadChange,
}: {
  onUnreadChange?: (count: number) => void;
}) {
  const { authFetch } = useAuth();

  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [statusFilter, setStatusFilter] = useState("active");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTicket, setActiveTicket] = useState<SupportTicketDoc | null>(null);
  const [messages, setMessages] = useState<SupportMessageDoc[]>([]);
  const [context, setContext] = useState<CustomerContext | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);

  // Composer state
  const [sending, setSending] = useState(false);
  const [updatingMeta, setUpdatingMeta] = useState(false);
  const [quotaDraft, setQuotaDraft] = useState<{
    userId: string;
    value: string;
  } | null>(null);
  const [savingQuota, setSavingQuota] = useState(false);

  const activeQuotaValue = context?.profile
    ? quotaDraft?.userId === context.profile.user_id
      ? quotaDraft.value
      : String(context.profile.max_concurrent_pods ?? 2)
    : "";

  async function handleSaveCustomerQuota() {
    if (!context?.profile) return;
    const parsed = Number(activeQuotaValue);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
      toast.error("Max pods must be a whole number between 0 and 100.");
      return;
    }
    setSavingQuota(true);
    try {
      const res = await authFetch("/api/admin/users/quota", {
        method: "PATCH",
        body: JSON.stringify({
          userId: context.profile.user_id,
          maxConcurrentPods: parsed,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to update quota");
      setContext((prev) =>
        prev && prev.profile
          ? {
              ...prev,
              profile: { ...prev.profile, max_concurrent_pods: parsed },
            }
          : prev
      );
      setQuotaDraft(null);
      toast.success(`Customer pod cap updated to ${parsed}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update quota");
    } finally {
      setSavingQuota(false);
    }
  }

  const ticketsRef = useRef<SupportTicketDoc[]>([]);
  ticketsRef.current = tickets;

  useEffect(() => {
    onUnreadChange?.(tickets.filter((t) => t.unread_by_admin).length);
  }, [tickets, onUnreadChange]);

  const loadTickets = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      params.set("status", statusFilter);
      params.set("priority", priorityFilter);
      if (searchQuery.trim()) params.set("q", searchQuery.trim());

      const res = await authFetch(`/api/admin/support/tickets?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          tickets?: SupportTicketDoc[];
          unreadCount?: number;
        };
        const list = data.tickets || [];
        setTickets(list);
        setSelectedId((prev) => {
          if (prev && list.some((t) => t.$id === prev)) return prev;
          return list[0]?.$id || null;
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load support queue");
    } finally {
      setLoadingList(false);
    }
  }, [authFetch, statusFilter, priorityFilter, searchQuery]);

  const loadThread = useCallback(
    async (ticketId: string) => {
      setLoadingThread(true);
      try {
        const res = await authFetch(
          `/api/admin/support/tickets/${encodeURIComponent(ticketId)}`
        );
        if (res.ok) {
          const data = (await res.json()) as {
            ticket: SupportTicketDoc;
            messages: SupportMessageDoc[];
            customerContext: CustomerContext;
          };
          const prevTicket = ticketsRef.current.find(
            (t) => t.$id === data.ticket.$id
          );
          const clearedUnread = Boolean(
            prevTicket?.unread_by_admin && !data.ticket.unread_by_admin
          );
          setActiveTicket(data.ticket);
          setMessages(data.messages || []);
          setContext(data.customerContext || null);
          setTickets((prev) =>
            prev.map((t) => (t.$id === data.ticket.$id ? data.ticket : t))
          );
          if (clearedUnread) {
            window.dispatchEvent(new Event("voltgpu:support-updated"));
          }
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load ticket");
      } finally {
        setLoadingThread(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (selectedId) {
      void loadThread(selectedId);
    } else {
      setActiveTicket(null);
      setMessages([]);
      setContext(null);
    }
  }, [selectedId, loadThread]);

  async function handleUpdateMeta(patch: {
    status?: SupportStatus;
    priority?: SupportPriority;
  }) {
    if (!activeTicket) return;
    setUpdatingMeta(true);
    try {
      const res = await authFetch(
        `/api/admin/support/tickets/${encodeURIComponent(activeTicket.$id)}`,
        {
          method: "PATCH",
          body: JSON.stringify(patch),
        }
      );
      const data = (await res.json()) as {
        ticket?: SupportTicketDoc;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        throw new Error(data.error || "Update failed");
      }
      setActiveTicket(data.ticket);
      setTickets((prev) =>
        prev.map((t) => (t.$id === data.ticket!.$id ? data.ticket! : t))
      );
      toast.success("Ticket updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setUpdatingMeta(false);
    }
  }

  async function handleSendMessage(payload: {
    body: string;
    attachments: SupportAttachmentMeta[];
    isInternalNote: boolean;
    markResolved: boolean;
  }): Promise<boolean> {
    if (!activeTicket || !payload.body.trim()) return false;
    setSending(true);
    try {
      const res = await authFetch(
        `/api/admin/support/tickets/${encodeURIComponent(activeTicket.$id)}/messages`,
        {
          method: "POST",
          body: JSON.stringify({
            body: payload.body,
            isInternalNote: payload.isInternalNote,
            markResolved: !payload.isInternalNote && payload.markResolved,
            attachments: payload.attachments,
          }),
        }
      );
      const data = (await res.json()) as {
        ticket?: SupportTicketDoc;
        message?: SupportMessageDoc;
        error?: string;
      };
      if (!res.ok || !data.message || !data.ticket) {
        throw new Error(data.error || "Failed to post message");
      }
      setMessages((prev) => [...prev, data.message!]);
      setActiveTicket(data.ticket);
      setTickets((prev) =>
        prev.map((t) => (t.$id === data.ticket!.$id ? data.ticket! : t))
      );
      toast.success(
        payload.isInternalNote
          ? "Internal note added"
          : payload.markResolved
            ? "Reply sent and ticket marked resolved"
            : "Reply sent to customer"
      );
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send");
      return false;
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <Card className="p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search subject, email, user, or ticket ID..."
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-40"
            >
              <option value="active">Active (Open)</option>
              <option value="all">All Statuses</option>
              {SUPPORT_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
            <Select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="w-36"
            >
              <option value="all">All Priorities</option>
              {SUPPORT_PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void loadTickets();
                if (selectedId) void loadThread(selectedId);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>
      </Card>

      {/* Queue + Thread + Customer Context */}
      {loadingList ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-4 p-4 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full bg-zinc-800/80" />
            ))}
          </Card>
          <Card className="lg:col-span-8 p-6 space-y-4">
            <Skeleton className="h-6 w-1/2 bg-zinc-800/80" />
            <Skeleton className="h-32 w-full bg-zinc-800/80" />
          </Card>
        </div>
      ) : tickets.length === 0 ? (
        <Card className="p-12 text-center space-y-2">
          <LifeBuoy className="h-7 w-7 text-zinc-500 mx-auto" />
          <h2 className="text-sm font-semibold text-white">No matching tickets</h2>
          <p className="text-xs text-zinc-400">
            All caught up! Adjust the filters above to view resolved or closed tickets.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Ticket Queue */}
          <Card className="xl:col-span-3 divide-y divide-zinc-800/80 overflow-hidden">
            <div className="px-4 py-3 bg-zinc-900/90 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Queue ({tickets.length})
            </div>
            <div className="max-h-[680px] overflow-y-auto divide-y divide-zinc-800/70">
              {tickets.map((t) => {
                const statusMeta = getStatusMeta(t.status);
                const priorityMeta = getPriorityMeta(t.priority);
                const isSelected = t.$id === selectedId;
                return (
                  <button
                    key={t.$id}
                    type="button"
                    onClick={() => setSelectedId(t.$id)}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-violet-500/15 border-l-2 border-l-violet-400"
                        : "hover:bg-zinc-900/80"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {t.unread_by_admin && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-violet-400"
                            title="Unread customer message"
                          />
                        )}
                        <span className="truncate text-xs font-semibold text-white">
                          {t.subject}
                        </span>
                      </div>
                      <span className="shrink-0 text-[10px] text-zinc-500">
                        {formatShortTime(t.last_message_at)}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-zinc-400">
                      {t.user_email || t.user_name || t.user_id}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <Badge variant={statusMeta.badgeVariant} className="text-[10px]">
                        {statusMeta.label}
                      </Badge>
                      <Badge variant={priorityMeta.badgeVariant} className="text-[10px]">
                        {priorityMeta.label}
                      </Badge>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Active Thread */}
          <Card className="xl:col-span-6 flex flex-col overflow-hidden">
            {loadingThread || !activeTicket ? (
              <div className="p-6 space-y-4">
                <Skeleton className="h-6 w-2/3 bg-zinc-800/80" />
                <Skeleton className="h-24 w-full bg-zinc-800/80" />
              </div>
            ) : (
              <>
                <div className="border-b border-zinc-800/80 bg-zinc-900/80 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-white">
                        {activeTicket.subject}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        <span>{getCategoryLabel(activeTicket.category)}</span>
                        <span>•</span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          #{activeTicket.$id.slice(-8)}
                        </span>
                        <span>•</span>
                        <span>
                          {new Date(activeTicket.$createdAt).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Select
                        value={activeTicket.status}
                        disabled={updatingMeta}
                        onChange={(e) =>
                          void handleUpdateMeta({
                            status: e.target.value as SupportStatus,
                          })
                        }
                        className="h-8 w-36 text-xs"
                      >
                        {SUPPORT_STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </Select>
                      <Select
                        value={activeTicket.priority}
                        disabled={updatingMeta}
                        onChange={(e) =>
                          void handleUpdateMeta({
                            priority: e.target.value as SupportPriority,
                          })
                        }
                        className="h-8 w-28 text-xs"
                      >
                        {SUPPORT_PRIORITIES.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                </div>

                {/* Official shadcn Chat Conversation */}
                <SupportChat
                  ticketId={activeTicket.$id}
                  messages={messages}
                  viewerRole="admin"
                  fallbackCustomerName={
                    context?.profile?.name ||
                    activeTicket.user_name ||
                    activeTicket.user_email ||
                    "Customer"
                  }
                  placeholder="Write a reply visible to the customer..."
                  allowInternalNotes
                  closed={
                    activeTicket.status === "closed" ||
                    activeTicket.status === "resolved"
                  }
                  closedStatus={
                    activeTicket.status === "resolved" ? "resolved" : "closed"
                  }
                  onReopen={() => void handleUpdateMeta({ status: "open" })}
                  reopening={updatingMeta}
                  onSend={(payload) => handleSendMessage(payload)}
                  sending={sending}
                  heightClassName="h-[460px]"
                />
              </>
            )}
          </Card>

          {/* Customer & Pod Context Sidebar */}
          <Card className="xl:col-span-3 p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <User className="h-3.5 w-3.5 text-emerald-400" />
              Customer Context
            </div>

            {!activeTicket || loadingThread ? (
              <div className="space-y-3">
                <Skeleton className="h-14 w-full bg-zinc-800/80" />
                <Skeleton className="h-20 w-full bg-zinc-800/80" />
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 space-y-1.5">
                  <div className="font-semibold text-white truncate">
                    {context?.profile?.name || activeTicket.user_name || "Unnamed User"}
                  </div>
                  <div className="text-zinc-400 truncate">
                    {context?.profile?.email || activeTicket.user_email || activeTicket.user_id}
                  </div>
                  <div className="pt-1.5 flex items-center justify-between border-t border-zinc-800/80">
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <Wallet className="h-3 w-3 text-emerald-400" />
                      Balance
                    </span>
                    <span className="font-mono font-semibold text-emerald-400">
                      {context?.profile
                        ? formatMicroUsd(context.profile.balance_micro_usd)
                        : "—"}
                    </span>
                  </div>
                  {context?.profile && (
                    <div className="flex items-center justify-between gap-2 text-zinc-400">
                      <span>Max Pods</span>
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          aria-label="Customer max concurrent pods"
                          value={activeQuotaValue}
                          onChange={(e) =>
                            setQuotaDraft({
                              userId: context.profile!.user_id,
                              value: e.target.value,
                            })
                          }
                          className="w-14 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-right font-mono text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                        />
                        {activeQuotaValue !==
                          String(context.profile.max_concurrent_pods ?? 2) && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={savingQuota}
                            onClick={() => void handleSaveCustomerQuota()}
                            className="h-6 px-2 text-[10px]"
                          >
                            {savingQuota ? "..." : "Save"}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {context?.relatedPod && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      <Cpu className="h-3.5 w-3.5" />
                      Linked Pod
                    </div>
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white truncate">
                          {context.relatedPod.name}
                        </span>
                        <Badge variant="default" className="text-[10px]">
                          {context.relatedPod.status}
                        </Badge>
                      </div>
                      <div className="text-zinc-300">
                        {context.relatedPod.gpu_count}x {context.relatedPod.gpu_model}
                      </div>
                      <div className="font-mono text-[10px] text-zinc-500 truncate">
                        Lium ID: {context.relatedPod.lium_pod_id}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Billed: {formatMicroUsd(context.relatedPod.total_billed_micro_usd)}
                      </div>
                    </div>
                  </div>
                )}

                {context && context.recentPods.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Recent Pods ({context.recentPods.length})
                    </div>
                    <div className="space-y-1.5">
                      {context.recentPods.map((p) => (
                        <div
                          key={p.$id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-zinc-200">
                              {p.name}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {p.gpu_count}x {p.gpu_model}
                            </div>
                          </div>
                          <Badge variant="default" className="text-[10px] shrink-0">
                            {p.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {context && context.recentLedger.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Recent Ledger
                    </div>
                    <div className="space-y-1.5">
                      {context.recentLedger.map((entry) => (
                        <div
                          key={entry.$id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-2.5 py-1.5"
                        >
                          <span className="truncate text-zinc-300">
                            {entry.type}
                          </span>
                          <span
                            className={`font-mono shrink-0 ${
                              entry.amount_micro_usd >= 0
                                ? "text-emerald-400"
                                : "text-zinc-400"
                            }`}
                          >
                            {entry.amount_micro_usd >= 0 ? "+" : ""}
                            {formatMicroUsd(entry.amount_micro_usd)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
