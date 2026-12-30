import React from "react";
import Link from "next/link";
import { ArrowUpRight, Mail, ShieldCheck } from "lucide-react";
import { BRAND } from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import { getActivePaymentProviderInfo } from "@/lib/payment-provider";
import { BrandLogo } from "@/components/brand-logo";
import { cn } from "@/lib/utils";

export interface SiteFooterProps {
  className?: string;
}

const PRODUCT_LINKS = [
  { label: "Browse GPUs", href: "/browse" },
  { label: "Cloud GPUs", href: "/gpus" },
  { label: "AI Apps", href: "/apps" },
  { label: "Prepaid Pricing", href: "/pricing" },
  { label: "Compare Clouds", href: "/compare" },
  { label: "Cloud Console", href: "/console" },
  { label: "Billing & Credits", href: "/billing" },
] as const;

const LEGAL_LINKS = [
  { label: "Terms of Service", href: "/terms" },
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Refund Policy", href: "/refunds" },
  { label: "Acceptable Use & Export Control", href: "/aup" },
] as const;

export function SiteFooter({ className }: SiteFooterProps) {
  const docsLink = getDocsHref("/");
  const year = new Date().getFullYear();

  return (
    <footer
      className={cn(
        "relative overflow-hidden border-t border-zinc-800/90 bg-zinc-950 text-zinc-400",
        className
      )}
    >
      {/* Subtle emerald top edge highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-500/45 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-48 w-[36rem] -translate-x-1/2 rounded-full bg-emerald-500/6 blur-3xl"
      />

      <div className="relative mx-auto max-w-7xl px-4 pt-14 pb-10 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-12 lg:gap-8">
          {/* Brand, Value Prop & Direct Support */}
          <div className="space-y-5 lg:col-span-5 lg:pr-8">
            <BrandLogo
              href="/"
              size="md"
              wordmarkClassName="[&>span]:text-lg"
            />
            <p className="max-w-sm text-sm leading-relaxed text-zinc-400">
              Dedicated Secure-tier NVIDIA GPU compute metered per second. Strict
              prepaid wallet controls, persistent storage, and native MCP
              automation—with zero surprise invoices.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={`mailto:${BRAND.supportEmail}`}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
              >
                <Mail className="h-3.5 w-3.5 text-emerald-400" />
                <span>{BRAND.supportEmail}</span>
              </a>
              <Link
                href="/tickets"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
              >
                <span>Support Portal</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {/* Product Column */}
          <div className="space-y-3.5 lg:col-span-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Product
            </h3>
            <ul className="space-y-2.5 text-sm">
              {PRODUCT_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-zinc-400 transition-colors hover:text-emerald-300"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Developers Column */}
          <div className="space-y-3.5 lg:col-span-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Developers
            </h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                {docsLink.external ? (
                  <a
                    href={docsLink.href}
                    className="text-zinc-400 transition-colors hover:text-emerald-300"
                  >
                    Documentation
                  </a>
                ) : (
                  <Link
                    href={docsLink.href}
                    className="text-zinc-400 transition-colors hover:text-emerald-300"
                  >
                    Documentation
                  </Link>
                )}
              </li>
              <li>
                <Link
                  href="/mcp"
                  className="text-zinc-400 transition-colors hover:text-emerald-300"
                >
                  MCP Server
                </Link>
              </li>
              <li>
                <a
                  href="/llms.txt"
                  className="text-zinc-400 transition-colors hover:text-emerald-300"
                >
                  llms.txt
                </a>
              </li>
              <li>
                <Link
                  href="/tickets"
                  className="text-zinc-400 transition-colors hover:text-emerald-300"
                >
                  Help &amp; Tickets
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal & Compliance Column */}
          <div className="space-y-3.5 lg:col-span-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Legal &amp; Compliance
            </h3>
            <ul className="space-y-2.5 text-sm">
              {LEGAL_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-zinc-400 transition-colors hover:text-emerald-300"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom Merchant of Record & Copyright Strip */}
        <div className="mt-12 flex flex-col items-center justify-center gap-4 border-t border-zinc-800/80 pt-6 text-center text-xs text-zinc-500">
          <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-1.5 text-[11px] text-zinc-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>
              Payments &amp; global tax compliance powered by{" "}
              <strong className="font-medium text-zinc-200">
                {getActivePaymentProviderInfo().name}
              </strong>{" "}
              (Merchant of Record)
            </span>
          </div>
          <p>
            © {year} {BRAND.name}. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
