import type { Metadata } from "next";
import { BRAND, TOPUP_MAX_USD, TOPUP_MIN_USD } from "@/lib/brand";

export function getBaseUrl(): string {
  return BRAND.appUrl.replace(/\/$/, "");
}

export function buildAbsoluteUrl(path: string): string {
  const base = getBaseUrl();
  if (!path || path === "/") return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function serializeJsonLd(
  data: Record<string, unknown> | Array<Record<string, unknown>>
): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildPageMetadata({
  title,
  description,
  path,
  ogType = "website",
}: {
  title: string;
  description: string;
  path: string;
  ogType?: "website" | "article";
}): Metadata {
  const canonical = path.startsWith("http")
    ? path
    : path.startsWith("/")
      ? path
      : `/${path}`;

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    openGraph: {
      type: ogType,
      url: canonical,
      siteName: BRAND.name,
      title,
      description,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export const LANDING_FAQ_ITEMS = [
  {
    question: "What does Dedicated Secure-Tier GPU mean?",
    answer:
      "Every pod runs on vetted, high-reliability datacenter hosts with dedicated NVIDIA GPUs (H100, H200, B200, RTX 4090/5090), full root SSH access, and isolated container networking—never oversubscribed shared vGPUs.",
  },
  {
    question: "What happens when my prepaid balance reaches $0?",
    answer:
      "We send automatic low-balance alerts before your wallet runs dry. If your balance reaches $0, running pods are stopped automatically so you can never incur runaway postpaid bills or surprise invoices.",
  },
  {
    question: "Do my model weights and data survive pod restarts?",
    answer:
      "Container local disks are ephemeral when a pod is terminated, but attachable persistent volumes and on-demand pod backups keep your weights, datasets, and checkpoints safely stored across sessions.",
  },
  {
    question: "Are there subscriptions or minimum commitments?",
    answer: `No. Top up any amount from $${TOPUP_MIN_USD} to $${TOPUP_MAX_USD.toLocaleString()} and pay only for the exact seconds your GPU pod is active. No recurring plans, no seat fees, and no sales calls required.`,
  },
  {
    question: `How do AI agents connect to ${BRAND.name}?`,
    answer: `${BRAND.name} exposes a standards-compliant Remote MCP server at /api/mcp supporting OAuth 2.1 and personal MCP API keys. Claude, Cursor, and custom agents can quote GPUs, deploy pods, run commands, and tear them down within your prepaid budget.`,
  },
] as const;
