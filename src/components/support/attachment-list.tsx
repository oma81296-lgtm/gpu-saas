"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, FileText, Loader2, Maximize2, X } from "lucide-react";
import type { SupportAttachmentMeta } from "@/lib/appwrite/config";
import { formatBytes, isImageMimeType } from "@/lib/support";
import { useAuth } from "@/components/auth-provider";

interface AttachmentListProps {
  ticketId: string;
  attachments: SupportAttachmentMeta[];
}

function ImageAttachmentTile({
  ticketId,
  attachment,
  onDownload,
}: {
  ticketId: string;
  attachment: SupportAttachmentMeta;
  onDownload: (att: SupportAttachmentMeta) => void;
}) {
  const { authFetch } = useAuth();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function loadPreview() {
      try {
        const res = await authFetch(
          `/api/support/attachments/${encodeURIComponent(attachment.fileId)}?ticketId=${encodeURIComponent(ticketId)}`
        );
        if (!res.ok) return;
        const blob = await res.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) setObjectUrl(createdUrl);
      } catch {
        // Fallback to download button if preview fails
      }
    }

    void loadPreview();
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [authFetch, attachment.fileId, ticketId]);

  return (
    <>
      <div className="group relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/90 max-w-[240px]">
        {objectUrl ? (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="block w-full cursor-pointer text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={objectUrl}
              alt={attachment.name}
              className="max-h-40 w-full object-cover transition-transform group-hover:scale-[1.02]"
            />
          </button>
        ) : (
          <div className="flex h-24 w-48 items-center justify-center text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-zinc-800/80 px-2.5 py-1.5 text-[11px]">
          <span className="truncate text-zinc-300" title={attachment.name}>
            {attachment.name}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {objectUrl && (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                title="View full size"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onDownload(attachment)}
              className="p-0.5 text-zinc-400 hover:text-emerald-400 cursor-pointer"
              title="Download"
            >
              <Download className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {lightboxOpen && objectUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-4 px-2 py-1 text-xs text-zinc-300">
              <span className="truncate font-medium">{attachment.name}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDownload(attachment)}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-900 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  className="rounded-md p-1 text-zinc-400 hover:bg-zinc-900 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={objectUrl}
              alt={attachment.name}
              className="max-h-[80vh] max-w-[85vw] rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}

export function AttachmentList({ ticketId, attachments }: AttachmentListProps) {
  const { authFetch } = useAuth();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  if (attachments.length === 0) return null;

  async function handleDownload(att: SupportAttachmentMeta) {
    setDownloadingId(att.fileId);
    try {
      const res = await authFetch(
        `/api/support/attachments/${encodeURIComponent(att.fileId)}?ticketId=${encodeURIComponent(ticketId)}&download=1`
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Download failed");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = att.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to download file");
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {attachments.map((att) =>
        isImageMimeType(att.mimeType) ? (
          <ImageAttachmentTile
            key={att.fileId}
            ticketId={ticketId}
            attachment={att}
            onDownload={(a) => void handleDownload(a)}
          />
        ) : (
          <button
            key={att.fileId}
            type="button"
            onClick={() => void handleDownload(att)}
            disabled={downloadingId === att.fileId}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs text-zinc-200 hover:border-emerald-500/40 hover:text-white transition-colors cursor-pointer"
          >
            {downloadingId === att.fileId ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
            ) : (
              <FileText className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <span className="max-w-[200px] truncate">{att.name}</span>
            <span className="text-[10px] text-zinc-500">
              {formatBytes(att.sizeBytes)}
            </span>
            <Download className="h-3 w-3 text-zinc-500" />
          </button>
        )
      )}
    </div>
  );
}
