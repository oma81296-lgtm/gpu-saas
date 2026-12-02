"use client";

import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, Image as ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import type { SupportAttachmentMeta } from "@/lib/appwrite/config";
import {
  ATTACHMENT_ACCEPT_ATTR,
  formatBytes,
  isImageMimeType,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from "@/lib/support";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/primitives";

interface AttachmentPickerProps {
  attachments: SupportAttachmentMeta[];
  onChange: (next: SupportAttachmentMeta[]) => void;
  disabled?: boolean;
}

export function AttachmentPicker({
  attachments,
  onChange,
  disabled,
}: AttachmentPickerProps) {
  const { authFetch } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFiles(fileList: FileList | null) {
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
        onChange([...attachments, ...uploaded]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT_ATTR}
          className="hidden"
          disabled={disabled || uploading}
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            disabled ||
            uploading ||
            attachments.length >= MAX_ATTACHMENTS_PER_MESSAGE
          }
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Paperclip className="h-3.5 w-3.5" />
          )}
          {uploading ? "Uploading..." : "Attach files"}
        </Button>
        <span className="text-[11px] text-zinc-500">
          PNG, JPG, WebP, GIF, PDF, TXT, LOG, JSON, CSV (max 10 MB, up to{" "}
          {MAX_ATTACHMENTS_PER_MESSAGE} files)
        </span>
      </div>

      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.fileId}
              className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-1.5 text-xs text-zinc-200"
            >
              {isImageMimeType(att.mimeType) ? (
                <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              )}
              <span className="max-w-[180px] truncate">{att.name}</span>
              <span className="text-[10px] text-zinc-500">
                {formatBytes(att.sizeBytes)}
              </span>
              <button
                type="button"
                onClick={() =>
                  onChange(attachments.filter((a) => a.fileId !== att.fileId))
                }
                className="text-zinc-500 hover:text-red-400 transition-colors cursor-pointer"
                aria-label={`Remove ${att.name}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
