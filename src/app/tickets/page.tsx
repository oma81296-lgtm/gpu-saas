"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  LifeBuoy,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import type {
  PodDoc,
  SupportAttachmentMeta,
  SupportCategory,
  SupportMessageDoc,
  SupportPriority,
  SupportTicketDoc,
} from "@/lib/appwrite/config";
import { BRAND } from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import {
  getCategoryLabel,
  getPriorityMeta,
  getStatusMeta,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
} from "@/lib/support";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { AttachmentPicker } from "@/components/support/attachment-picker";
import { SupportChat } from "@/components/support/support-chat";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

interface RelatedPodSummary {
  $id: string;
  name: string;
  gpu_model: string;
  gpu_count: number;
  status: string;
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function SupportPageContent() {
  const { user, loading: authLoading, authFetch } = useAuth();
  const userId = user?.userId || null;
  const searchParams = useSearchParams();

  const [tickets, setTickets] = useState<SupportTicketDoc[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTicket, setActiveTicket] = useState<SupportTicketDoc | null>(null);
  const [messages, setMessages] = useState<SupportMessageDoc[]>([]);
  const [relatedPod, setRelatedPod] = useState<RelatedPodSummary | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);

  // User's pods for the "Related Pod" selector
  const [pods, setPods] = useState<PodDoc[]>([]);

  // New ticket modal state
  const [showNewModal, setShowNewModal] = useState(false);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<SupportCategory>("pod_issue");
  const [priority, setPriority] = useState<SupportPriority>("normal");
  const [relatedPodId, setRelatedPodId] = useState("");
  const [initialMessage, setInitialMessage] = useState("");
  const [newAttachments, setNewAttachments] = useState<SupportAttachmentMeta[]>([]);
  const [creating, setCreating] = useState(false);

  // Reply composer state
  const [sendingReply, setSendingReply] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Support deep links like /tickets?ticket=<id> or /tickets?new=1&category=pod_issue&podId=...
  useEffect(() => {
    const ticketParam = searchParams.get("ticket");
    if (ticketParam) {
      setSelectedId(ticketParam);
    }
    if (searchParams.get("new") === "1") {
      setShowNewModal(true);
    }
    const cat = searchParams.get("category") as SupportCategory | null;
    if (cat && SUPPORT_CATEGORIES.some((c) => c.value === cat)) {
      setCategory(cat);
    }
    const pid = searchParams.get("podId");
    if (pid) {
      setRelatedPodId(pid);
    }
  }, [searchParams]);

  const loadTickets = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await authFetch("/api/support/tickets");
      if (res.ok) {
        const data = (await res.json()) as { tickets?: SupportTicketDoc[] };
        const list = data.tickets || [];
        setTickets(list);
        setSelectedId((prev) => {
          if (prev && list.some((t) => t.$id === prev)) return prev;
          return list[0]?.$id || null;
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load tickets");
    } finally {
      setLoadingList(false);
    }
  }, [userId, authFetch]);

  const loadPods = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await authFetch("/api/pods");
      if (res.ok) {
        const data = (await res.json()) as { pods?: PodDoc[] };
        setPods(data.pods || []);
      }
    } catch {
      // Non-critical
    }
  }, [userId, authFetch]);

  const loadThread = useCallback(
    async (ticketId: string) => {
      setLoadingThread(true);
      try {
        const res = await authFetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            ticket: SupportTicketDoc;
            messages: SupportMessageDoc[];
            relatedPod: RelatedPodSummary | null;
          };
          setActiveTicket(data.ticket);
          setMessages(data.messages || []);
          setRelatedPod(data.relatedPod || null);
          let clearedUnread = false;
          setTickets((prev) =>
            prev.map((t) => {
              if (t.$id === data.ticket.$id) {
                if (t.unread_by_user && !data.ticket.unread_by_user) {
                  clearedUnread = true;
                }
                return data.ticket;
              }
              return t;
            })
          );
          if (clearedUnread) {
            window.dispatchEvent(new Event("voltgpu:support-updated"));
          }
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load thread");
      } finally {
        setLoadingThread(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    if (!authLoading && userId) {
      void loadTickets();
      void loadPods();
    } else if (!authLoading && !userId) {
      setLoadingList(false);
    }
  }, [authLoading, userId, loadTickets, loadPods]);

  useEffect(() => {
    if (selectedId && userId) {
      void loadThread(selectedId);
    } else {
      setActiveTicket(null);
      setMessages([]);
      setRelatedPod(null);
    }
  }, [selectedId, userId, loadThread]);

  // Live-update ticket list and active conversation when a realtime staff reply arrives
  useEffect(() => {
    if (!userId) return;
    const onRealtimeReply = (e: Event) => {
      const detail = (e as CustomEvent<{ ticketId?: string }>).detail;
      void loadTickets();
      if (detail?.ticketId && detail.ticketId === selectedId) {
        void loadThread(detail.ticketId);
      }
    };
    window.addEventListener("voltgpu:support-reply", onRealtimeReply);
    return () =>
      window.removeEventListener("voltgpu:support-reply", onRealtimeReply);
  }, [userId, selectedId, loadTickets, loadThread]);

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await authFetch("/api/support/tickets", {
        method: "POST",
        body: JSON.stringify({
          subject,
          category,
          priority,
          relatedPodId: relatedPodId || null,
          message: initialMessage,
          attachments: newAttachments,
        }),
      });
      const data = (await res.json()) as {
        ticket?: SupportTicketDoc;
        error?: string;
        details?: string[];
      };
      if (!res.ok || !data.ticket) {
        throw new Error(data.details?.[0] || data.error || "Failed to create ticket");
      }
      toast.success("Support ticket created! Our team has been notified.");
      setShowNewModal(false);
      setSubject("");
      setInitialMessage("");
      setNewAttachments([]);
      setRelatedPodId("");
      setPriority("normal");
      setTickets((prev) => [data.ticket!, ...prev]);
      setSelectedId(data.ticket.$id);
      window.dispatchEvent(new Event("voltgpu:support-updated"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create ticket");
    } finally {
      setCreating(false);
    }
  }

  async function handleSendReply(payload: {
    body: string;
    attachments: SupportAttachmentMeta[];
  }): Promise<boolean> {
    if (!activeTicket || !payload.body.trim()) return false;
    setSendingReply(true);
    try {
      const res = await authFetch(
        `/api/support/tickets/${encodeURIComponent(activeTicket.$id)}/messages`,
        {
          method: "POST",
          body: JSON.stringify({
            body: payload.body,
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
        throw new Error(data.error || "Failed to send reply");
      }
      setMessages((prev) => [...prev, data.message!]);
      setActiveTicket(data.ticket);
      setTickets((prev) => [
        data.ticket!,
        ...prev.filter((t) => t.$id !== data.ticket!.$id),
      ]);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send reply");
      return false;
    } finally {
      setSendingReply(false);
    }
  }

  async function handleToggleClose(nextStatus: "closed" | "waiting_on_staff") {
    if (!activeTicket) return;
    setUpdatingStatus(true);
    try {
      const res = await authFetch(
        `/api/support/tickets/${encodeURIComponent(activeTicket.$id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const data = (await res.json()) as { ticket?: SupportTicketDoc; error?: string };
      if (!res.ok || !data.ticket) {
        throw new Error(data.error || "Failed to update ticket");
      }
      setActiveTicket(data.ticket);
      setTickets((prev) =>
        prev.map((t) => (t.$id === data.ticket!.$id ? data.ticket! : t))
      );
      toast.success(
        nextStatus === "closed" ? "Ticket closed" : "Ticket reopened"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update ticket");
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <AppShell>
      {!authLoading && !user ? (
        <Card className="p-12 text-center space-y-4">
          <LifeBuoy className="h-8 w-8 text-emerald-400 mx-auto" />
          <h1 className="text-lg font-semibold text-white">
            Customer Support
          </h1>
          <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
            Sign in to create and track support tickets directly from your
            console, or email our team directly at{" "}
            <a
              href={`mailto:${BRAND.supportEmail}`}
              className="font-medium text-emerald-400 hover:underline"
            >
              {BRAND.supportEmail}
            </a>{" "}
            for billing, refund, or technical assistance.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link href="/login">
              <Button size="sm">Sign in</Button>
            </Link>
            <a href={`mailto:${BRAND.supportEmail}`}>
              <Button variant="outline" size="sm">
                Email {BRAND.supportEmail}
              </Button>
            </a>
          </div>
        </Card>
      ) : (
        <div className="-mx-4 -my-6 sm:-mx-6 lg:-mx-8 flex h-[calc(100dvh-3.5rem)] flex-col overflow-hidden">
          {/* Main Docked Split View */}
          {loadingList ? (
            <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
              <div className="w-full lg:w-[320px] xl:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800/80 p-4 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-20 w-full bg-zinc-800/80" />
                ))}
              </div>
              <div className="flex-1 p-6 space-y-4">
                <Skeleton className="h-6 w-1/2 bg-zinc-800/80" />
                <Skeleton className="h-32 w-full bg-zinc-800/80" />
              </div>
            </div>
          ) : tickets.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <Card className="w-full max-w-md p-10 text-center space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                  <LifeBuoy className="h-6 w-6" />
                </div>
                <h2 className="text-base font-semibold text-white">
                  No support tickets yet
                </h2>
                <p className="text-xs text-zinc-400">
                  Need help with a pod, SSH connection, or billing credit? Open a ticket and attach screenshots or terminal logs — replies appear live right here.
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <Button size="sm" onClick={() => setShowNewModal(true)}>
                    <Plus className="h-3.5 w-3.5" />
                    New Ticket
                  </Button>
                  {getDocsHref("/").external ? (
                    <a href={getDocsHref("/").href}>
                      <Button variant="outline" size="sm">
                        <BookOpen className="h-3.5 w-3.5" />
                        Read Docs
                      </Button>
                    </a>
                  ) : (
                    <Link href={getDocsHref("/").href}>
                      <Button variant="outline" size="sm">
                        <BookOpen className="h-3.5 w-3.5" />
                        Read Docs
                      </Button>
                    </Link>
                  )}
                </div>
              </Card>
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 flex-col lg:flex-row">
              {/* Left Ticket List Rail */}
              <div className="flex w-full lg:w-[320px] xl:w-[340px] shrink-0 flex-col border-b lg:border-b-0 lg:border-r border-zinc-800/80 bg-zinc-950/60 max-h-[34vh] lg:max-h-none">
                <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/70 px-3.5 py-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Tickets ({tickets.length})
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-zinc-400 hover:text-white"
                      title="Refresh tickets"
                      onClick={() => {
                        void loadTickets();
                        if (selectedId) void loadThread(selectedId);
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setShowNewModal(true)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New
                    </Button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/70">
                  {tickets.map((t) => {
                    const statusMeta = getStatusMeta(t.status);
                    const priorityMeta = getPriorityMeta(t.priority);
                    const isSelected = t.$id === selectedId;
                    return (
                      <button
                        key={t.$id}
                        type="button"
                        onClick={() => setSelectedId(t.$id)}
                        className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-emerald-500/10 border-l-2 border-l-emerald-400"
                            : "hover:bg-zinc-900/80"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {t.unread_by_user && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-emerald-400"
                                title="New reply from support"
                              />
                            )}
                            <span className="truncate text-sm font-medium text-white">
                              {t.subject}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11px] text-zinc-500">
                            {formatRelativeTime(t.last_message_at)}
                          </span>
                        </div>
                        {t.last_message_preview && (
                          <p className="mt-1 line-clamp-1 text-xs text-zinc-400">
                            {t.last_message_preview}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <Badge variant={statusMeta.badgeVariant} className="text-[10px]">
                            {statusMeta.label}
                          </Badge>
                          <Badge variant={priorityMeta.badgeVariant} className="text-[10px]">
                            {priorityMeta.label}
                          </Badge>
                          <span className="text-[10px] text-zinc-500">
                            {getCategoryLabel(t.category)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Docked Chat UI */}
              <div className="flex flex-1 min-w-0 min-h-0 flex-col bg-zinc-950/30">
                {loadingThread || !activeTicket ? (
                  <div className="p-6 space-y-4">
                    <Skeleton className="h-6 w-2/3 bg-zinc-800/80" />
                    <Skeleton className="h-24 w-full bg-zinc-800/80" />
                    <Skeleton className="h-24 w-5/6 bg-zinc-800/80" />
                  </div>
                ) : (
                  <>
                    {/* Thread Header */}
                    <div className="border-b border-zinc-800/80 bg-zinc-900/80 p-4 sm:p-5">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-semibold text-white">
                              {activeTicket.subject}
                            </h2>
                            <Badge variant={getStatusMeta(activeTicket.status).badgeVariant}>
                              {getStatusMeta(activeTicket.status).label}
                            </Badge>
                            <Badge variant={getPriorityMeta(activeTicket.priority).badgeVariant}>
                              {getPriorityMeta(activeTicket.priority).label}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                            <span>{getCategoryLabel(activeTicket.category)}</span>
                            <span>•</span>
                            <span className="font-mono text-[11px] text-zinc-500">
                              #{activeTicket.$id.slice(-8)}
                            </span>
                            <span>•</span>
                            <span>
                              Opened {new Date(activeTicket.$createdAt).toLocaleString()}
                            </span>
                          </div>
                        </div>

                        {activeTicket.status !== "closed" &&
                          activeTicket.status !== "resolved" && (
                            <div className="flex items-center gap-2 shrink-0">
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={updatingStatus}
                                onClick={() => void handleToggleClose("closed")}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Close Ticket
                              </Button>
                            </div>
                          )}
                      </div>

                      {relatedPod && (
                        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-xs">
                          <div className="flex items-center gap-2 text-zinc-300">
                            <Cpu className="h-3.5 w-3.5 text-emerald-400" />
                            <span>
                              Linked Pod:{" "}
                              <strong className="text-white">{relatedPod.name}</strong> (
                              {relatedPod.gpu_count}x {relatedPod.gpu_model})
                            </span>
                          </div>
                          <Badge variant="default" className="text-[10px]">
                            {relatedPod.status}
                          </Badge>
                        </div>
                      )}
                    </div>

                    {/* Official shadcn Chat Conversation */}
                    <SupportChat
                      ticketId={activeTicket.$id}
                      messages={messages}
                      viewerRole="user"
                      fallbackCustomerName={user?.name || user?.email || "You"}
                      placeholder="Write a message to support..."
                      closed={
                        activeTicket.status === "closed" ||
                        activeTicket.status === "resolved"
                      }
                      closedStatus={
                        activeTicket.status === "resolved" ? "resolved" : "closed"
                      }
                      onReopen={() => void handleToggleClose("waiting_on_staff")}
                      reopening={updatingStatus}
                      onSend={(payload) => handleSendReply(payload)}
                      sending={sendingReply}
                      fillHeight
                    />
                  </>
                )}
              </div>
            </div>
          )}

          {/* New Ticket Modal */}
          {showNewModal && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
              onClick={() => !creating && setShowNewModal(false)}
            >
              <Card
                className="w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-5 bg-zinc-950 border-zinc-800"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-white">
                      Open a Support Ticket
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewModal(false)}
                    disabled={creating}
                    className="rounded-md p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Quick doc deflection */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-xs text-zinc-300">
                  <span>
                    Looking for SSH setup, GPU pricing, or billing guides?
                  </span>
                  {getDocsHref("/").external ? (
                    <a
                      href={getDocsHref("/").href}
                      className="shrink-0 font-medium text-emerald-400 hover:underline"
                    >
                      Check Docs →
                    </a>
                  ) : (
                    <Link
                      href={getDocsHref("/").href}
                      className="shrink-0 font-medium text-emerald-400 hover:underline"
                    >
                      Check Docs →
                    </Link>
                  )}
                </div>

                <form onSubmit={handleCreateTicket} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="ticket-subject">Subject</Label>
                    <Input
                      id="ticket-subject"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g., Pod stuck in starting state on RTX 4090"
                      required
                      minLength={3}
                      maxLength={200}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-category">Category</Label>
                      <Select
                        id="ticket-category"
                        value={category}
                        onChange={(e) =>
                          setCategory(e.target.value as SupportCategory)
                        }
                      >
                        {SUPPORT_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-priority">Priority</Label>
                      <Select
                        id="ticket-priority"
                        value={priority}
                        onChange={(e) =>
                          setPriority(e.target.value as SupportPriority)
                        }
                      >
                        {SUPPORT_PRIORITIES.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {pods.length > 0 && (
                    <div className="space-y-1.5">
                      <Label htmlFor="ticket-pod">
                        Affected Pod <span className="text-zinc-500">(optional)</span>
                      </Label>
                      <Select
                        id="ticket-pod"
                        value={relatedPodId}
                        onChange={(e) => setRelatedPodId(e.target.value)}
                      >
                        <option value="">None / Not pod-specific</option>
                        {pods.map((p) => (
                          <option key={p.$id} value={p.$id}>
                            {p.name} — {p.gpu_count}x {p.gpu_model} ({p.status})
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="ticket-message">Description</Label>
                    <Textarea
                      id="ticket-message"
                      value={initialMessage}
                      onChange={(e) => setInitialMessage(e.target.value)}
                      placeholder="Describe what happened, any error messages, and steps to reproduce..."
                      rows={5}
                      required
                      minLength={5}
                    />
                  </div>

                  <AttachmentPicker
                    attachments={newAttachments}
                    onChange={setNewAttachments}
                    disabled={creating}
                  />

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={creating}
                      onClick={() => setShowNewModal(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={creating}>
                      {creating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Submit Ticket
                    </Button>
                  </div>
                </form>
              </Card>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}

export default function SupportPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <Card className="p-8">
            <Skeleton className="h-8 w-48 bg-zinc-800/80" />
          </Card>
        </AppShell>
      }
    >
      <SupportPageContent />
    </Suspense>
  );
}
