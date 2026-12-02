"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CreditCard, Loader2, ShieldCheck, Wallet } from "lucide-react";
import type { CreditLedgerDoc } from "@/lib/appwrite/config";
import { CREDIT_PACKS, formatMicroUsd } from "@/lib/brand";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { useTopUp } from "@/components/topup-provider";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

export default function BillingPage() {
  const { user, loading: authLoading, authFetch, refreshProfile } = useAuth();
  const { startOverlayCheckout, checkingOutPackId, verifyingCheckoutId } =
    useTopUp();
  const [balanceMicro, setBalanceMicro] = useState(0);
  const [ledger, setLedger] = useState<CreditLedgerDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBilling = useCallback(
    async (): Promise<number | null> => {
      if (!user) return null;
      try {
        const res = await authFetch("/api/billing");
        const data = (await res.json()) as {
          balanceMicroUsd?: number;
          ledger?: CreditLedgerDoc[];
        };
        const nextBalance = data.balanceMicroUsd ?? user.balanceMicroUsd;
        setBalanceMicro(nextBalance);
        setLedger(data.ledger || []);
        return nextBalance;
      } finally {
        setLoading(false);
      }
    },
    [user, authFetch]
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) return;
    let active = true;
    void authFetch("/api/billing")
      .then((res) => res.json())
      .then((data: { balanceMicroUsd?: number; ledger?: CreditLedgerDoc[] }) => {
        if (!active) return;
        setBalanceMicro(data.balanceMicroUsd ?? user.balanceMicroUsd);
        setLedger(data.ledger || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user, authFetch]);

  // Refresh balance & ledger immediately when an in-app overlay top-up completes
  useEffect(() => {
    const onBillingUpdated = () => {
      void loadBilling();
    };
    window.addEventListener("voltgpu:billing-updated", onBillingUpdated);
    return () =>
      window.removeEventListener("voltgpu:billing-updated", onBillingUpdated);
  }, [loadBilling]);

  // Handle legacy/hosted checkout redirect (?status=success&checkout_id=...&signature=...)
  useEffect(() => {
    if (authLoading || !user || typeof window === "undefined") return;
    const rawSearch = window.location.search;
    const params = new URLSearchParams(rawSearch);
    const status = params.get("status");
    const checkoutId = params.get("checkout_id");

    if (status !== "success" && !checkoutId) return;

    window.history.replaceState({}, "", "/billing");

    if (checkoutId) {
      const toastId = toast.loading("Verifying payment with Creem...");
      void (async () => {
        try {
          const res = await authFetch("/api/billing/verify", {
            method: "POST",
            body: JSON.stringify({
              checkoutId,
              redirectQuery: rawSearch,
            }),
          });
          const data = (await res.json()) as {
            credited?: boolean;
            addedMicroUsd?: number;
            error?: string;
          };
          await loadBilling();
          await refreshProfile();
          if (res.ok && data.credited) {
            toast.success(
              `${
                typeof data.addedMicroUsd === "number"
                  ? formatMicroUsd(data.addedMicroUsd)
                  : "Credits"
              } added to your wallet!`,
              { id: toastId }
            );
          } else if (!res.ok) {
            toast.error(data.error || "Payment verification failed", {
              id: toastId,
            });
          } else {
            toast.info("Payment received! Updating your wallet balance...", {
              id: toastId,
            });
          }
        } catch {
          toast.error("Could not verify payment right now", { id: toastId });
        }
      })();
      return;
    }

    // Fallback polling when redirected without checkout_id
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
  }, [authLoading, user, authFetch, loadBilling, refreshProfile]);

  return (
    <AppShell>
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Billing &amp; Credits
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Prepaid GPU wallet metered per second. Instant in-app checkout powered
            by Creem Merchant of Record.
          </p>
        </div>

        {!authLoading && !user ? (
          <Card className="p-10 text-center space-y-3">
            <p className="text-sm text-zinc-400">
              Sign in to view your wallet balance and purchase credit packs.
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
                  Verifying your payment with Creem and crediting your wallet...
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
                    Available Balance
                  </div>
                  {authLoading || loading ? (
                    <Skeleton className="h-9 w-32 mt-1 bg-zinc-800/80" />
                  ) : (
                    <div className="text-3xl font-mono font-bold text-white tabular-nums">
                      {formatMicroUsd(balanceMicro)}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-xs text-zinc-400 space-y-1 sm:text-right">
                <div>Launch buffer: ≥30 minutes of retail runtime</div>
                <div>Auto-warning: &lt;15 min left • Auto-stop: $0.00</div>
              </div>
            </Card>

            {/* Credit Packs */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-emerald-400" />
                  Top Up Prepaid Credits
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Secure in-app overlay • Tax calculated by Creem at checkout
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {CREDIT_PACKS.map((pack) => {
                  const isCheckingOut = checkingOutPackId === pack.id;
                  return (
                    <Card
                      key={pack.id}
                      className={`p-5 flex flex-col justify-between ${
                        "popular" in pack && pack.popular
                          ? "border-emerald-500/50 bg-emerald-500/5"
                          : ""
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">
                            {pack.label}
                          </span>
                          {"popular" in pack && pack.popular && (
                            <Badge variant="emerald">Popular</Badge>
                          )}
                        </div>
                        <div className="text-2xl font-mono font-bold text-emerald-400">
                          ${pack.usd}
                        </div>
                        <p className="text-xs text-zinc-400">{pack.description}</p>
                      </div>
                      <Button
                        className="w-full mt-4"
                        size="sm"
                        disabled={checkingOutPackId !== null}
                        onClick={() =>
                          void startOverlayCheckout(pack.id, {
                            onSuccess: () => {
                              void loadBilling();
                            },
                          })
                        }
                      >
                        {isCheckingOut ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Opening Checkout...
                          </>
                        ) : (
                          <>
                            <CreditCard className="h-3.5 w-3.5" />
                            Buy Credits
                          </>
                        )}
                      </Button>
                    </Card>
                  );
                })}
              </div>
            </section>

            {/* Ledger History */}
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-white">
                Credit Ledger
              </h2>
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
                    {loading ? (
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
                          No credit transactions yet.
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
              </Card>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
