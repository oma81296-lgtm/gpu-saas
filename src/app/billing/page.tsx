"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Download, ExternalLink, Loader2, Plus, Receipt, Wallet } from "lucide-react";
import type { CreditLedgerDoc } from "@/lib/appwrite/config";
import {
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  formatMicroUsd,
  formatUsd,
  usdToMicroUsd,
} from "@/lib/brand";
import {
  getActivePaymentProviderInfo,
  type PaymentProvider,
} from "@/lib/payment-provider";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import {
  consumeLastCheckoutSession,
  useTopUp,
} from "@/components/topup-provider";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

type LedgerFilterType = "all" | CreditLedgerDoc["type"];

const LEDGER_FILTER_OPTIONS: Array<{ value: LedgerFilterType; label: string }> = [
  { value: "all", label: "All" },
  { value: "topup", label: "Top-ups" },
  { value: "pod_usage", label: "Usage" },
  { value: "refund", label: "Refunds" },
  { value: "admin_adjustment", label: "Adjustments" },
];

const LEDGER_PAGE_SIZE = 25;

interface BillingResponse {
  balanceMicroUsd?: number;
  ledger?: CreditLedgerDoc[];
  pagination?: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
    total: number;
  };
  error?: string;
}

export default function BillingPage() {
  const { user, loading: authLoading, authFetch, refreshProfile } = useAuth();
  const { openTopUpModal, verifyCheckout, verifyingCheckoutId } = useTopUp();
  const [balanceMicro, setBalanceMicro] = useState<number | null>(null);
  const [ledger, setLedger] = useState<CreditLedgerDoc[]>([]);
  const [filterType, setFilterType] = useState<LedgerFilterType>("all");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalLedger, setTotalLedger] = useState(0);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [openingPortal, setOpeningPortal] = useState(false);
  const handledTopUpParamRef = useRef(false);

  useEffect(() => {
    if (authLoading || !user || handledTopUpParamRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const rawTopUp = params.get("topup");
    if (!rawTopUp) return;
    handledTopUpParamRef.current = true;

    const amountUsd = Number(rawTopUp);
    if (
      Number.isFinite(amountUsd) &&
      amountUsd >= TOPUP_MIN_USD &&
      amountUsd <= TOPUP_MAX_USD
    ) {
      openTopUpModal({
        minRecommendedMicroUsd: usdToMicroUsd(amountUsd),
        reason: `Complete your ${formatUsd(amountUsd, 0)} prepaid credit top-up`,
      });
    }

    params.delete("topup");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);
  }, [authLoading, user, openTopUpModal]);

  const loadBilling = useCallback(
    async (opts?: {
      type?: LedgerFilterType;
      cursor?: string | null;
      append?: boolean;
    }): Promise<number | null> => {
      if (!user) return null;
      const activeType = opts?.type ?? filterType;
      const append = Boolean(opts?.append);
      const cursor = opts?.cursor ?? null;

      if (append) {
        setLoadingMore(true);
      } else {
        setLedgerLoading(true);
      }

      try {
        const params = new URLSearchParams({
          limit: String(LEDGER_PAGE_SIZE),
          type: activeType,
        });
        if (cursor) params.set("cursor", cursor);

        const res = await authFetch(`/api/billing?${params.toString()}`);
        const data = (await res.json()) as BillingResponse;
        if (!res.ok) {
          throw new Error(data.error || "Failed to load billing history");
        }

        const nextBalance = data.balanceMicroUsd ?? user.balanceMicroUsd;
        const rows = data.ledger || [];
        setBalanceMicro(nextBalance);
        setLedger((prev) => (append ? [...prev, ...rows] : rows));
        setHasMore(Boolean(data.pagination?.hasMore));
        setNextCursor(data.pagination?.nextCursor ?? null);
        setTotalLedger(data.pagination?.total ?? rows.length);
        return nextBalance;
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to load billing history"
        );
        return null;
      } finally {
        if (append) {
          setLoadingMore(false);
        } else {
          setLedgerLoading(false);
        }
      }
    },
    [user, authFetch, filterType]
  );

  const handleFilterChange = useCallback(
    (nextType: LedgerFilterType) => {
      if (nextType === filterType) return;
      setLedgerLoading(true);
      setFilterType(nextType);
      setNextCursor(null);
      setHasMore(false);
    },
    [filterType]
  );

  const handleOpenPortal = useCallback(async () => {
    if (!user || openingPortal) return;
    setOpeningPortal(true);
    try {
      const res = await authFetch("/api/billing/portal", { method: "POST" });
      const data = (await res.json()) as { portalUrl?: string; error?: string };
      if (!res.ok || !data.portalUrl) {
        throw new Error(data.error || "Could not open invoices portal");
      }
      window.open(data.portalUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not open invoices portal"
      );
    } finally {
      setOpeningPortal(false);
    }
  }, [user, openingPortal, authFetch]);

  const handleExportCsv = useCallback(async () => {
    if (!user || exportingCsv) return;
    setExportingCsv(true);
    try {
      const params = new URLSearchParams({
        format: "csv",
        type: filterType,
      });
      const res = await authFetch(`/api/billing?${params.toString()}`);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Failed to export CSV");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `voltgpu-ledger-${filterType}-${dateStr}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Credit ledger exported as CSV");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "CSV export failed");
    } finally {
      setExportingCsv(false);
    }
  }, [user, exportingCsv, filterType, authFetch]);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    const params = new URLSearchParams({
      limit: String(LEDGER_PAGE_SIZE),
      type: filterType,
    });
    void authFetch(`/api/billing?${params.toString()}`)
      .then((res) => res.json() as Promise<BillingResponse>)
      .then((data) => {
        if (!active) return;
        const rows = data.ledger || [];
        setBalanceMicro(data.balanceMicroUsd ?? user.balanceMicroUsd);
        setLedger(rows);
        setHasMore(Boolean(data.pagination?.hasMore));
        setNextCursor(data.pagination?.nextCursor ?? null);
        setTotalLedger(data.pagination?.total ?? rows.length);
      })
      .catch(() => {
        if (active) toast.error("Failed to load billing history");
      })
      .finally(() => {
        if (active) setLedgerLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user, filterType, authFetch]);

  // Refresh balance & ledger immediately when a verified checkout updates billing
  useEffect(() => {
    const onBillingUpdated = () => {
      void loadBilling({ type: filterType, cursor: null, append: false });
    };
    window.addEventListener("voltgpu:billing-updated", onBillingUpdated);
    return () =>
      window.removeEventListener("voltgpu:billing-updated", onBillingUpdated);
  }, [loadBilling, filterType]);

  // Handle hosted checkout return (?status=success&provider=whop|kelviq&amount=...)
  useEffect(() => {
    if (authLoading || !user || typeof window === "undefined") return;
    const rawSearch = window.location.search;
    const params = new URLSearchParams(rawSearch);
    const status = params.get("status") || params.get("checkout_status");
    const checkoutId =
      params.get("payment_id") ||
      params.get("receipt_id") ||
      params.get("checkout_id");
    const rawProvider = params.get("provider");
    const returnProvider: PaymentProvider | undefined =
      rawProvider === "whop" || rawProvider === "kelviq"
        ? rawProvider
        : checkoutId?.startsWith("pay_") || checkoutId?.startsWith("ch_")
          ? "whop"
          : undefined;

    if (status === "cancelled" || status === "canceled") {
      consumeLastCheckoutSession(returnProvider);
      window.history.replaceState({}, "", "/billing");
      toast.info("Checkout was canceled. No charges were made.");
      return;
    }

    if (status !== "success" && !checkoutId) return;

    window.history.replaceState({}, "", "/billing");

    if (checkoutId) {
      consumeLastCheckoutSession(returnProvider);
      void verifyCheckout(checkoutId, { provider: returnProvider });
      return;
    }

    const lastSession = consumeLastCheckoutSession(returnProvider);
    if (lastSession?.checkoutId) {
      void verifyCheckout(lastSession.checkoutId, {
        provider: lastSession.provider,
      });
      return;
    }

    // Fallback: refresh balance while webhook completes
    toast.success("Payment received! Updating your wallet balance...");
    let attempts = 0;
    const interval = setInterval(async () => {
      attempts++;
      await loadBilling();
      await refreshProfile();
      if (attempts >= 5) {
        clearInterval(interval);
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [authLoading, user, verifyCheckout, loadBilling, refreshProfile]);

  return (
    <AppShell>
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Billing &amp; Credits
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Prepaid GPU wallet metered per second.
            </p>
          </div>
          {user && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={openingPortal}
                onClick={() => void handleOpenPortal()}
              >
                {openingPortal ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Receipt className="h-4 w-4" />
                )}
                View Invoices
                <ExternalLink className="h-3.5 w-3.5 opacity-70" />
              </Button>
              <Button size="sm" onClick={() => openTopUpModal()}>
                <Plus className="h-4 w-4" />
                Top Up Balance
              </Button>
            </div>
          )}
        </div>

        {!authLoading && !user ? (
          <Card className="p-10 text-center space-y-3">
            <p className="text-sm text-zinc-400">
              Sign in to view your wallet balance and top up prepaid credits.
            </p>
            <Link href="/login">
              <Button size="sm">Sign in</Button>
            </Link>
          </Card>
        ) : (
          <>
            {verifyingCheckoutId && (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400 shrink-0" />
                <span>
                  Verifying your payment with{" "}
                  {getActivePaymentProviderInfo().name} and crediting your
                  wallet...
                </span>
              </div>
            )}

            {/* Wallet Summary */}
            <Card className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  <Wallet className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-zinc-400">
                    Credit Balance
                  </div>
                  {authLoading ? (
                    <Skeleton className="h-9 w-32 mt-1 bg-zinc-800/80" />
                  ) : (
                    <div className="text-3xl font-mono font-bold text-white tabular-nums">
                      {formatMicroUsd(balanceMicro ?? user?.balanceMicroUsd ?? 0)}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-xs text-zinc-400 space-y-1 sm:text-right">
                <div>Launch buffer: ≥30 minutes of retail runtime</div>
                <div>Auto-warning: &lt;15 min left • Auto-stop: $0.00</div>
              </div>
            </Card>

            {/* Ledger History */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-base font-semibold text-white">
                    Credit Ledger
                  </h2>
                  {!ledgerLoading && (
                    <span className="text-xs text-zinc-500 font-mono tabular-nums">
                      {totalLedger > 0
                        ? `Showing ${ledger.length} of ${totalLedger}`
                        : "0 entries"}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="tablist"
                    aria-label="Filter credit ledger by type"
                    className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 p-1"
                  >
                    {LEDGER_FILTER_OPTIONS.map((opt) => {
                      const active = filterType === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => handleFilterChange(opt.value)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                              : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={exportingCsv || ledgerLoading}
                    onClick={() => void handleExportCsv()}
                  >
                    {exportingCsv ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Exporting...
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" />
                        Export CSV
                      </>
                    )}
                  </Button>
                </div>
              </div>
              <Card className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Note</th>
                      <th className="px-4 py-3 font-medium text-right">Amount</th>
                      <th className="px-4 py-3 font-medium text-right">
                        Balance After
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {ledgerLoading ? (
                      Array.from({ length: 4 }).map((_, i) => (
                        <tr key={i}>
                          <td className="px-4 py-3">
                            <Skeleton className="h-3.5 w-28 bg-zinc-800/80" />
                          </td>
                          <td className="px-4 py-3">
                            <Skeleton className="h-5 w-16 rounded-md bg-zinc-800/80" />
                          </td>
                          <td className="px-4 py-3">
                            <Skeleton className="h-3.5 w-48 bg-zinc-800/80" />
                          </td>
                          <td className="px-4 py-3">
                            <Skeleton className="h-3.5 w-16 ml-auto bg-zinc-800/80" />
                          </td>
                          <td className="px-4 py-3">
                            <Skeleton className="h-3.5 w-16 ml-auto bg-zinc-800/80" />
                          </td>
                        </tr>
                      ))
                    ) : ledger.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-zinc-500"
                        >
                          {filterType === "all"
                            ? "No credit transactions yet."
                            : "No matching transactions for this filter."}
                        </td>
                      </tr>
                    ) : (
                      ledger.map((row) => (
                        <tr key={row.$id} className="hover:bg-zinc-900/50">
                          <td className="px-4 py-3 text-zinc-400 whitespace-nowrap">
                            {new Date(row.$createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                row.type === "topup"
                                  ? "emerald"
                                  : row.type === "refund"
                                    ? "red"
                                    : row.type === "pod_usage"
                                      ? "default"
                                      : "cyan"
                              }
                            >
                              {row.type}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-zinc-300">
                            {row.note || "—"}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono font-medium ${
                              row.amount_micro_usd >= 0
                                ? "text-emerald-400"
                                : "text-zinc-300"
                            }`}
                          >
                            {row.amount_micro_usd >= 0 ? "+" : ""}
                            {formatMicroUsd(row.amount_micro_usd, 4)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-zinc-400">
                            {formatMicroUsd(row.balance_after_micro_usd, 4)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                {hasMore && nextCursor && (
                  <div className="flex items-center justify-center border-t border-zinc-800/80 px-4 py-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loadingMore}
                      onClick={() =>
                        void loadBilling({
                          type: filterType,
                          cursor: nextCursor,
                          append: true,
                        })
                      }
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading more...
                        </>
                      ) : (
                        `Load More (${Math.max(0, totalLedger - ledger.length)} remaining)`
                      )}
                    </Button>
                  </div>
                )}
              </Card>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
