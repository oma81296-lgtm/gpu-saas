"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowUp,
  Check,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  SupportAttachmentMeta,
  SupportMessageDoc,
} from "@/lib/appwrite/config";
import {
  ATTACHMENT_ACCEPT_ATTR,
  formatBytes,
  isImageMimeType,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  parseAttachments,
} from "@/lib/support";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { AttachmentList } from "@/components/support/attachment-list";
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
} from "@/components/ui/avatar";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Badge, Button } from "@/components/ui/primitives";

interface SupportChatProps {
  ticketId: string;
  messages: SupportMessageDoc[];
  viewerRole: "user" | "admin";
  fallbackCustomerName?: string;
  placeholder?: string;
  allowInternalNotes?: boolean;
  closed?: boolean;
  closedStatus?: "closed" | "resolved";
  onReopen?: () => void;
  reopening?: boolean;
  onSend: (payload: {
    body: string;
    attachments: SupportAttachmentMeta[];
    isInternalNote: boolean;
    markResolved: boolean;
  }) => Promise<boolean>;
  sending: boolean;
  heightClassName?: string;
  fillHeight?: boolean;
}

function getInitials(name?: string | null): string {
  if (!name) return "U";
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getDateLabel(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

function formatMessageTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function SupportChat({
  ticketId,
  messages,
  viewerRole,
  fallbackCustomerName,
  placeholder,
  allowInternalNotes = false,
  closed = false,
  closedStatus = "closed",
  onReopen,
  reopening = false,
  onSend,
  sending,
  heightClassName = "h-[440px]",
  fillHeight = false,
}: SupportChatProps) {
  const { authFetch } = useAuth();
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState<SupportAttachmentMeta[]>([]);
  const [replyMode, setReplyMode] = useState<"public" | "internal">("public");
  const [uploading, setUploading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [ticketId, messages.length]);

  async function handleFileSelect(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const remaining = MAX_ATTACHMENTS_PER_MESSAGE - attachments.length;
    if (remaining <= 0) {
      toast.error(`Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} attachments per message`);
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    setUploading(true);
    const uploaded: SupportAttachmentMeta[] = [];

    try {
      for (const file of files) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          toast.error(`${file.name} exceeds the 10 MB limit`);
          continue;
        }
        const formData = new FormData();
        formData.append("file", file);
        const res = await authFetch("/api/support/attachments", {
          method: "POST",
          body: formData,
        });
        const data = (await res.json()) as {
          attachment?: SupportAttachmentMeta;
          error?: string;
        };
        if (!res.ok || !data.attachment) {
          toast.error(data.error || `Failed to upload ${file.name}`);
          continue;
        }
        uploaded.push(data.attachment);
      }
      if (uploaded.length > 0) {
        setAttachments((prev) => [...prev, ...uploaded]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function submitMessage(markResolved = false) {
    const trimmed = body.trim();
    if (!trimmed || sending || uploading) return;
    const ok = await onSend({
      body: trimmed,
      attachments,
      isInternalNote: allowInternalNotes && replyMode === "internal",
      markResolved: replyMode === "public" && markResolved,
    });
    if (ok) {
      setBody("");
      setAttachments([]);
    }
  }

  const isInternal = allowInternalNotes && replyMode === "internal";

  return (
    <div className={cn("flex flex-col", fillHeight && "flex-1 min-h-0")}>
      {/* Conversation Stream */}
      <ScrollArea
        className={cn(
          "w-full bg-zinc-950/40",
          fillHeight ? "flex-1 min-h-0" : heightClassName
        )}
      >
        <div className="flex flex-col gap-1 p-4 sm:p-5">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-zinc-500">
              <MessageSquare className="h-7 w-7 mb-2 opacity-50" />
              <p className="text-xs">No messages in this conversation yet.</p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prev = idx > 0 ? messages[idx - 1] : null;
              const dateLabel = getDateLabel(msg.$createdAt);
              const prevDateLabel = prev ? getDateLabel(prev.$createdAt) : null;
              const showDateDivider = dateLabel !== prevDateLabel;

              const isSameSenderAsPrev =
                Boolean(prev) &&
                !showDateDivider &&
                prev!.sender_id === msg.sender_id &&
                prev!.sender_role === msg.sender_role &&
                prev!.is_internal_note === msg.is_internal_note &&
                new Date(msg.$createdAt).getTime() -
                  new Date(prev!.$createdAt).getTime() <
                  5 * 60_000;

              const isOwn =
                !msg.is_internal_note && msg.sender_role === viewerRole;
              const isStaff = msg.sender_role === "admin";
              const msgAttachments = parseAttachments(msg.attachments_json);
              const senderDisplay =
                msg.sender_name ||
                (isStaff ? "Support Team" : fallbackCustomerName || "User");

              return (
                <React.Fragment key={msg.$id}>
                  {showDateDivider && (
                    <div className="my-3 flex items-center gap-3">
                      <Separator className="flex-1 bg-zinc-800/80" />
                      <span className="rounded-full border border-zinc-800/90 bg-zinc-900/90 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                        {dateLabel}
                      </span>
                      <Separator className="flex-1 bg-zinc-800/80" />
                    </div>
                  )}

                  {msg.is_internal_note ? (
                    /* Admin Internal Note Callout */
                    <div className="my-1.5 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/10 px-4 py-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                            <Lock className="h-3 w-3" />
                            {senderDisplay}
                          </span>
                          <Badge variant="amber" className="text-[10px]">
                            Internal Note
                          </Badge>
                        </div>
                        <span className="text-[11px] text-amber-300/80">
                          {formatMessageTime(msg.$createdAt)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
                        {msg.body}
                      </p>
                      <AttachmentList
                        ticketId={ticketId}
                        attachments={msgAttachments}
                      />
                    </div>
                  ) : isOwn ? (
                    /* Right-Aligned Outgoing Chat Bubble */
                    <div
                      className={cn(
                        "flex flex-col items-end",
                        isSameSenderAsPrev ? "mt-0.5" : "mt-3"
                      )}
                    >
                      <div
                        className={cn(
                          "max-w-[82%] sm:max-w-[75%] rounded-2xl px-4 py-2.5 shadow-sm text-zinc-100",
                          isSameSenderAsPrev ? "rounded-tr-md" : "rounded-br-sm",
                          viewerRole === "admin"
                            ? "border border-violet-500/30 bg-violet-500/15"
                            : "border border-emerald-500/30 bg-emerald-500/15"
                        )}
                      >
                        <p className="whitespace-pre-wrap text-sm leading-relaxed">
                          {msg.body}
                        </p>
                        <AttachmentList
                          ticketId={ticketId}
                          attachments={msgAttachments}
                        />
                      </div>
                      <div className="mt-1 flex items-center gap-1 px-1 text-[10px] text-zinc-500">
                        <span>{formatMessageTime(msg.$createdAt)}</span>
                        <Check className="h-3 w-3 text-emerald-400/80" />
                      </div>
                    </div>
                  ) : (
                    /* Left-Aligned Incoming Chat Bubble with shadcn Avatar */
                    <div
                      className={cn(
                        "flex items-end gap-2.5",
                        isSameSenderAsPrev ? "mt-0.5" : "mt-3"
                      )}
                    >
                      <div className="w-8 shrink-0">
                        {!isSameSenderAsPrev && (
                          <Avatar size="default">
                            <AvatarFallback
                              className={cn(
                                "text-xs font-semibold",
                                isStaff
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                  : "bg-zinc-800 text-zinc-200 border border-zinc-700"
                              )}
                            >
                              {isStaff ? (
                                <ShieldCheck className="h-4 w-4" />
                              ) : (
                                getInitials(senderDisplay)
                              )}
                            </AvatarFallback>
                            {isStaff && (
                              <AvatarBadge className="bg-emerald-400 ring-zinc-950" />
                            )}
                          </Avatar>
                        )}
                      </div>

                      <div className="flex max-w-[82%] sm:max-w-[75%] flex-col items-start">
                        {!isSameSenderAsPrev && (
                          <div className="mb-1 flex items-center gap-1.5 px-1">
                            <span className="text-xs font-medium text-zinc-300">
                              {senderDisplay}
                            </span>
                            {isStaff && (
                              <Badge variant="emerald" className="px-1.5 py-0 text-[10px]">
                                Staff
                              </Badge>
                            )}
                          </div>
                        )}
                        <div
                          className={cn(
                            "rounded-2xl border px-4 py-2.5 shadow-sm",
                            isSameSenderAsPrev ? "rounded-tl-md" : "rounded-bl-sm",
                            isStaff
                              ? "border-emerald-500/25 bg-zinc-900/95 text-zinc-100"
                              : "border-zinc-800 bg-zinc-900/90 text-zinc-100"
                          )}
                        >
                          <p className="whitespace-pre-wrap text-sm leading-relaxed">
                            {msg.body}
                          </p>
                          <AttachmentList
                            ticketId={ticketId}
                            attachments={msgAttachments}
                          />
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-zinc-500">
                          {formatMessageTime(msg.$createdAt)}
                        </span>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* Official shadcn InputGroup Chat Composer (or Closed Notice) */}
      {closed ? (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-zinc-800/80 bg-zinc-900/60 px-4 py-3.5 text-xs text-zinc-400">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span>
              This ticket is {closedStatus} and no longer accepts new messages.
            </span>
          </div>
          {onReopen && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reopening}
              onClick={onReopen}
              className="shrink-0"
            >
              {reopening ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              Reopen Ticket
            </Button>
          )}
        </div>
      ) : (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitMessage(false);
        }}
        className="border-t border-zinc-800/80 bg-zinc-900/50 p-3 sm:p-4"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT_ATTR}
          className="hidden"
          disabled={sending || uploading}
          onChange={(e) => void handleFileSelect(e.target.files)}
        />

        <InputGroup
          className={cn(
            "rounded-xl border bg-zinc-950/90 transition-colors",
            isInternal
              ? "border-amber-500/40 bg-amber-500/[0.04] has-[[data-slot=input-group-control]:focus-visible]:border-amber-400/70 has-[[data-slot=input-group-control]:focus-visible]:ring-amber-500/20"
              : "border-zinc-800 has-[[data-slot=input-group-control]:focus-visible]:border-emerald-500/50 has-[[data-slot=input-group-control]:focus-visible]:ring-emerald-500/20"
          )}
        >
          {(allowInternalNotes || attachments.length > 0) && (
            <InputGroupAddon
              align="block-start"
              className="flex-wrap justify-between gap-2 border-b border-zinc-800/70 px-3 py-2"
            >
              {allowInternalNotes && (
                <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-900/90 p-0.5">
                  <button
                    type="button"
                    onClick={() => setReplyMode("public")}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                      replyMode === "public"
                        ? "bg-violet-500/25 text-violet-200"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    Public Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyMode("internal")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                      replyMode === "internal"
                        ? "bg-amber-500/25 text-amber-200"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    <Lock className="h-3 w-3" />
                    Internal Note
                  </button>
                </div>
              )}

              {attachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {attachments.map((att) => (
                    <span
                      key={att.fileId}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
                    >
                      {isImageMimeType(att.mimeType) ? (
                        <ImageIcon className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <FileText className="h-3 w-3 text-zinc-400" />
                      )}
                      <span className="max-w-[140px] truncate">{att.name}</span>
                      <span className="text-[10px] text-zinc-500">
                        {formatBytes(att.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) =>
                            prev.filter((a) => a.fileId !== att.fileId)
                          )
                        }
                        className="text-zinc-500 hover:text-red-400 cursor-pointer"
                        aria-label={`Remove ${att.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </InputGroupAddon>
          )}

          <InputGroupTextarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void submitMessage(false);
              }
            }}
            placeholder={
              isInternal
                ? "Write a private internal note (only visible to admins)..."
                : placeholder || "Write a message..."
            }
            rows={2}
            className="min-h-[64px] max-h-40 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500"
            disabled={sending}
          />

          <InputGroupAddon
            align="block-end"
            className="justify-between gap-2 px-2.5 pb-2 pt-1"
          >
            <div className="flex items-center gap-2">
              <InputGroupButton
                type="button"
                variant="ghost"
                size="xs"
                disabled={
                  sending ||
                  uploading ||
                  attachments.length >= MAX_ATTACHMENTS_PER_MESSAGE
                }
                onClick={() => fileInputRef.current?.click()}
                className="text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Paperclip className="h-3.5 w-3.5" />
                )}
                <span>
                  {uploading
                    ? "Uploading..."
                    : attachments.length > 0
                      ? `Attach (${attachments.length}/${MAX_ATTACHMENTS_PER_MESSAGE})`
                      : "Attach"}
                </span>
              </InputGroupButton>

              <InputGroupText className="hidden sm:inline-flex text-[11px] text-zinc-500">
                Ctrl+Enter to send
              </InputGroupText>
            </div>

            <div className="flex items-center gap-1.5">
              {allowInternalNotes && !isInternal && (
                <InputGroupButton
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={sending || uploading || !body.trim()}
                  onClick={() => void submitMessage(true)}
                  className="h-7 border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-200 hover:bg-zinc-800 hover:text-white"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  Reply &amp; Resolve
                </InputGroupButton>
              )}

              <InputGroupButton
                type="submit"
                variant="default"
                size="icon-sm"
                disabled={sending || uploading || !body.trim()}
                title={isInternal ? "Add internal note" : "Send message"}
                className={cn(
                  "h-7 w-7 rounded-full transition-colors",
                  isInternal
                    ? "bg-amber-500 text-zinc-950 hover:bg-amber-400"
                    : viewerRole === "admin"
                      ? "bg-violet-500 text-zinc-950 dark:text-white hover:bg-violet-400"
                      : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                )}
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isInternal ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </InputGroupButton>
            </div>
          </InputGroupAddon>
        </InputGroup>
      </form>
      )}
    </div>
  );
}
