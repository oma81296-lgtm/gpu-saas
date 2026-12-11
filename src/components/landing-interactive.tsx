"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, Copy } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { useTopUp } from "@/components/topup-provider";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/primitives";
import {
  BRAND,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  formatUsd,
  usdToMicroUsd,
} from "@/lib/brand";
import { cn } from "@/lib/utils";

export function LandingAccountCta({
  variant = "outline",
  size = "lg",
  signedOutLabel = "Create Free Account",
  signedInLabel = "Go to Console",
  showArrow = false,
  className,
}: {
  variant?: "default" | "outline" | "ghost";
  size?: "sm" | "default" | "lg";
  signedOutLabel?: string;
  signedInLabel?: string;
  showArrow?: boolean;
  className?: string;
}) {
  const { user, mfaRequired } = useAuth();
  const href = user ? "/console" : mfaRequired ? "/mfa-challenge" : "/register";
  const label = user ? signedInLabel : signedOutLabel;

  return (
    <Link
      href={href}
      className={cn(buttonVariants({ variant, size }), className)}
    >
      <span>{label}</span>
      {showArrow && <ArrowRight className="h-4 w-4" />}
    </Link>
  );
}

export function LandingTopUpCta({
  usd,
  tier,
  isPopular,
}: {
  usd: number;
  tier: string;
  isPopular: boolean;
}) {
  const { user, mfaRequired } = useAuth();
  const { openTopUpModal } = useTopUp();
  const buttonClass = cn(
    buttonVariants({
      variant: isPopular ? "default" : "outline",
      size: "sm",
    }),
    "w-full mt-2 cursor-pointer"
  );

  if (user) {
    return (
      <button
        type="button"
        onClick={() =>
          openTopUpModal({
            minRecommendedMicroUsd: usdToMicroUsd(usd),
            reason: `Add ${formatUsd(usd, 0)} (${tier}) to your prepaid wallet`,
          })
        }
        className={buttonClass}
      >
        Top up {formatUsd(usd, 0)}
      </button>
    );
  }

  const nextPath = `/billing?topup=${usd}`;
  const href = mfaRequired
    ? `/mfa-challenge?next=${encodeURIComponent(nextPath)}`
    : `/register?next=${encodeURIComponent(nextPath)}`;

  return (
    <Link href={href} className={buttonClass}>
      Get started
    </Link>
  );
}

export function LandingQuickstartCard({ appUrl }: { appUrl: string }) {
  const [copied, setCopied] = useState(false);
  const baseUrl = appUrl.replace(/\/$/, "");
  const snippet = `# Connect your AI agent via Remote MCP
Endpoint: ${baseUrl}/api/mcp

# Authenticate with OAuth 2.1 or a personal MCP key
Authorization: Bearer <your-mcp-api-key>

# SSH straight into a running pod
ssh -p 22041 root@gpu-node.example`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 p-5 font-mono text-xs text-zinc-300 space-y-3 overflow-x-auto">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 border-b border-zinc-800/80 pb-2">
        <span>Remote MCP Quickstart</span>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">OAuth 2.1 / Bearer Key</span>
          <button
            type="button"
            onClick={handleCopy}
            aria-label={copied ? "Copied quickstart commands" : "Copy quickstart commands"}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-[11px] font-sans font-medium text-zinc-300 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                <span className="text-emerald-300">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="leading-relaxed text-zinc-300">
        <code>{snippet}</code>
      </pre>
    </div>
  );
}

const FAQ_ITEMS = [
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
    question: "How do AI agents connect to VoltGPU?",
    answer: `${BRAND.name} exposes a standards-compliant Remote MCP server at /api/mcp supporting OAuth 2.1 and personal MCP API keys. Claude, Cursor, and custom agents can quote GPUs, deploy pods, run commands, and tear them down within your prepaid budget.`,
  },
] as const;

export function LandingFaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="faq"
      className="mt-24 scroll-mt-24"
      aria-labelledby="faq-heading"
    >
      <div className="max-w-2xl space-y-2 mb-8">
        <h2
          id="faq-heading"
          className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
        >
          Frequently asked questions
        </h2>
        <p className="text-sm text-zinc-400 sm:text-base">
          Straight answers on Secure-tier hardware, prepaid billing, and data
          persistence.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {FAQ_ITEMS.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <Card
              key={item.question}
              className="overflow-hidden border-zinc-800/90 transition-colors hover:border-zinc-700/90"
            >
              <button
                type="button"
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                aria-expanded={isOpen}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/60"
              >
                <span className="text-sm font-semibold text-white sm:text-base">
                  {item.question}
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200",
                    isOpen && "rotate-180 text-emerald-400"
                  )}
                />
              </button>
              {isOpen && (
                <div className="border-t border-zinc-800/70 px-5 py-4 text-sm leading-relaxed text-zinc-400">
                  {item.answer}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
