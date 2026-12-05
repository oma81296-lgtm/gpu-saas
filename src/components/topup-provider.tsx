"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  captureAffiliateRef,
  openCheckout,
  type CreemCheckoutCompleted,
  type CreemCheckoutHandle,
} from "@creem_io/embed";
import { toast } from "sonner";
import {
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { CREDIT_PACKS, formatMicroUsd } from "@/lib/brand";
import { useAuth } from "./auth-provider";
import { useTheme } from "./theme-provider";
import { Badge } from "./ui/primitives";

export interface TopUpModalOptions {
  /** Optional shortfall/minimum micro-USD needed (e.g., from DeployDrawer) to highlight the best pack. */
  minRecommendedMicroUsd?: number;
  /** Optional short context line shown in the modal header. */
  reason?: string;
  /** Optional callback fired after server-verified credit fulfillment completes. */
  onSuccess?: (newBalanceMicroUsd: number) => void;
}

export interface OverlayCheckoutOptions {
  onSuccess?: (newBalanceMicroUsd: number) => void;
}

export interface VerifyCheckoutOptions {
  redirectQuery?: string;
  onSuccess?: (newBalanceMicroUsd: number) => void;
}

interface TopUpContextValue {
  openTopUpModal: (options?: TopUpModalOptions) => void;
  startOverlayCheckout: (
    packId: string,
    options?: OverlayCheckoutOptions
  ) => Promise<void>;
  verifyCheckout: (
    checkoutId: string,
    options?: VerifyCheckoutOptions
  ) => Promise<void>;
  checkingOutPackId: string | null;
  verifyingCheckoutId: string | null;
}

const TopUpContext = createContext<TopUpContextValue | null>(null);

const PENDING_CHECKOUT_STORAGE_KEY = "voltgpu:pending-checkout";
const PENDING_CHECKOUT_TTL_MS = 15 * 60 * 1000;
const OVERLAY_READY_TIMEOUT_MS = 7000;

interface PendingCheckoutRecord {
  checkoutId: string;
  redirectQuery?: string;
  savedAt: number;
}

function savePendingCheckout(record: PendingCheckoutRecord): void {
  try {
    sessionStorage.setItem(PENDING_CHECKOUT_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage quota / private mode errors
  }
}

function loadPendingCheckout(): PendingCheckoutRecord | null {
  try {
    const raw = sessionStorage.getItem(PENDING_CHECKOUT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCheckoutRecord>;
    if (
      typeof parsed.checkoutId !== "string" ||
      !parsed.checkoutId.trim() ||
      typeof parsed.savedAt !== "number"
    ) {
      sessionStorage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > PENDING_CHECKOUT_TTL_MS) {
      sessionStorage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
      return null;
    }
    return {
      checkoutId: parsed.checkoutId,
      redirectQuery:
        typeof parsed.redirectQuery === "string"
          ? parsed.redirectQuery
          : undefined,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

function clearPendingCheckout(): void {
  try {
    sessionStorage.removeItem(PENDING_CHECKOUT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function normalizeCustomHost(raw: string | undefined): string {
  const trimmed = (raw || "").trim().toLowerCase();
  if (!trimmed) return "";
  try {
    return new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//, "").split("/")[0];
  }
}

function isSafeCreemUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const customHost = normalizeCustomHost(
      process.env.NEXT_PUBLIC_CREEM_CHECKOUT_DOMAIN
    );
    if (customHost && host === customHost) return true;
    return host === "creem.io" || host.endsWith(".creem.io");
  } catch {
    return false;
  }
}

export function TopUpProvider({ children }: { children: React.ReactNode }) {
  const { user, authFetch, refreshProfile } = useAuth();
  const { theme } = useTheme();

  const [modalOpen, setModalOpen] = useState(false);
  const [modalOptions, setModalOptions] = useState<TopUpModalOptions>({});
  const [checkingOutPackId, setCheckingOutPackId] = useState<string | null>(null);
  const [verifyingCheckoutId, setVerifyingCheckoutId] = useState<string | null>(
    null
  );

  const activeHandleRef = useRef<CreemCheckoutHandle | null>(null);
  const overlayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const verifyingIdRef = useRef<string | null>(null);

  const clearOverlayTimeout = useCallback(() => {
    if (overlayTimeoutRef.current !== null) {
      clearTimeout(overlayTimeoutRef.current);
      overlayTimeoutRef.current = null;
    }
  }, []);

  // Capture Creem affiliate ref token early for cross-page embed attribution
  useEffect(() => {
    try {
      captureAffiliateRef();
    } catch {
      // no-op
    }
  }, []);

  // Clean up any open Creem overlay or pending timer on unmount
  useEffect(() => {
    return () => {
      clearOverlayTimeout();
      activeHandleRef.current?.close();
      activeHandleRef.current = null;
    };
  }, [clearOverlayTimeout]);

  const verifyCheckout = useCallback(
    async (checkoutId: string, options?: VerifyCheckoutOptions) => {
      const cleanId = checkoutId.trim();
      if (!cleanId) return;
      if (verifyingIdRef.current === cleanId) return;

      verifyingIdRef.current = cleanId;
      setVerifyingCheckoutId(cleanId);
      savePendingCheckout({
        checkoutId: cleanId,
        redirectQuery: options?.redirectQuery,
        savedAt: Date.now(),
      });

      const toastId = toast.loading("Verifying payment with Creem...");

      try {
        const maxAttempts = 6;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const res = await authFetch("/api/billing/verify", {
            method: "POST",
            body: JSON.stringify({
              checkoutId: cleanId,
              ...(options?.redirectQuery
                ? { redirectQuery: options.redirectQuery }
                : {}),
            }),
          });

          const data = (await res.json()) as {
            status?: string;
            credited?: boolean;
            addedMicroUsd?: number;
            packLabel?: string;
            balanceMicroUsd?: number;
            error?: string;
          };

          if (res.ok && data.credited) {
            clearPendingCheckout();
            await refreshProfile();
            window.dispatchEvent(new CustomEvent("voltgpu:billing-updated"));
            const addedStr =
              typeof data.addedMicroUsd === "number"
                ? formatMicroUsd(data.addedMicroUsd)
                : "Credits";
            toast.success(`${addedStr} added to your wallet!`, {
              id: toastId,
            });
            if (typeof data.balanceMicroUsd === "number") {
              options?.onSuccess?.(data.balanceMicroUsd);
            }
            return;
          }

          if (res.status >= 400 && res.status !== 409) {
            clearPendingCheckout();
            throw new Error(data.error || "Payment verification failed");
          }

          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 1500));
          }
        }

        // Still settling asynchronously via webhook
        clearPendingCheckout();
        await refreshProfile();
        window.dispatchEvent(new CustomEvent("voltgpu:billing-updated"));
        toast.info(
          "Payment received! Credits will appear in your balance within a few seconds.",
          { id: toastId }
        );
      } catch (err) {
        clearPendingCheckout();
        toast.error(
          err instanceof Error ? err.message : "Could not verify payment yet",
          { id: toastId }
        );
      } finally {
        if (verifyingIdRef.current === cleanId) {
          verifyingIdRef.current = null;
        }
        setVerifyingCheckoutId((curr) => (curr === cleanId ? null : curr));
      }
    },
    [authFetch, refreshProfile]
  );

  // Resume any pending checkout verification if the page was refreshed mid-verification
  useEffect(() => {
    if (!user) return;
    const pending = loadPendingCheckout();
    if (!pending) return;
    void verifyCheckout(pending.checkoutId, {
      redirectQuery: pending.redirectQuery,
    });
  }, [user, verifyCheckout]);

  const openHostedCheckout = useCallback(
    async (packId: string) => {
      const toastId = toast.loading("Opening hosted checkout page...");
      try {
        const res = await authFetch("/api/billing/checkout", {
          method: "POST",
          body: JSON.stringify({ packId, mode: "hosted" }),
        });
        const data = (await res.json()) as {
          checkoutUrl?: string;
          error?: string;
        };
        if (!res.ok || !data.checkoutUrl) {
          throw new Error(data.error || "Failed to create hosted checkout");
        }
        if (!isSafeCreemUrl(data.checkoutUrl)) {
          throw new Error("Blocked untrusted checkout URL.");
        }
        clearOverlayTimeout();
        activeHandleRef.current?.close();
        activeHandleRef.current = null;
        toast.dismiss(toastId);
        window.location.assign(data.checkoutUrl);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Could not open hosted checkout",
          { id: toastId }
        );
      }
    },
    [authFetch, clearOverlayTimeout]
  );

  const startOverlayCheckout = useCallback(
    async (packId: string, options?: OverlayCheckoutOptions) => {
      if (!user) {
        toast.error("Please sign in to top up credits.");
        return;
      }
      if (checkingOutPackId) return;

      setCheckingOutPackId(packId);
      try {
        const res = await authFetch("/api/billing/checkout", {
          method: "POST",
          body: JSON.stringify({ packId, mode: "overlay" }),
        });

        const data = (await res.json()) as {
          checkoutUrl?: string;
          checkoutId?: string;
          error?: string;
        };

        if (!res.ok || !data.checkoutUrl) {
          throw new Error(data.error || "Failed to create checkout session");
        }

        if (!isSafeCreemUrl(data.checkoutUrl)) {
          throw new Error("Blocked untrusted checkout URL.");
        }

        // Close our pack-picker modal so Creem's overlay sits cleanly on top
        setModalOpen(false);
        clearOverlayTimeout();
        activeHandleRef.current?.close();

        const serverCheckoutId = data.checkoutId || "";
        let completed = false;
        let ready = false;

        let handle: CreemCheckoutHandle;
        try {
          handle = openCheckout({
            checkoutUrl: data.checkoutUrl,
            theme,
            onReady: () => {
              ready = true;
              clearOverlayTimeout();
              setCheckingOutPackId(null);
            },
            onComplete: (detail: CreemCheckoutCompleted) => {
              completed = true;
              clearOverlayTimeout();
              setCheckingOutPackId(null);
              activeHandleRef.current?.close();
              activeHandleRef.current = null;

              const verifiedId = detail.checkoutId || serverCheckoutId;
              if (verifiedId) {
                void verifyCheckout(verifiedId, {
                  onSuccess: options?.onSuccess,
                });
              } else {
                void refreshProfile();
                window.dispatchEvent(new CustomEvent("voltgpu:billing-updated"));
                toast.success("Payment received! Updating wallet balance...");
              }
            },
            onClose: () => {
              clearOverlayTimeout();
              setCheckingOutPackId(null);
              activeHandleRef.current = null;
              if (!completed) {
                // User closed the overlay before completing payment — no error needed
              }
            },
          });
        } catch {
          // If the embed SDK fails to mount (e.g., strict CSP/ad-blocker), fall back to hosted checkout
          setCheckingOutPackId(null);
          await openHostedCheckout(packId);
          return;
        }

        activeHandleRef.current = handle;

        // If onReady doesn't fire within OVERLAY_READY_TIMEOUT_MS, offer one-click hosted fallback
        overlayTimeoutRef.current = setTimeout(() => {
          if (ready || completed) return;
          setCheckingOutPackId(null);
          toast.warning("Checkout overlay is taking longer than expected", {
            description:
              "Your browser or ad-blocker may be blocking the embedded checkout.",
            duration: 12000,
            action: {
              label: "Open Checkout Page",
              onClick: () => {
                void openHostedCheckout(packId);
              },
            },
          });
        }, OVERLAY_READY_TIMEOUT_MS);
      } catch (err) {
        clearOverlayTimeout();
        toast.error(err instanceof Error ? err.message : "Checkout failed");
        setCheckingOutPackId(null);
      }
    },
    [
      user,
      checkingOutPackId,
      authFetch,
      theme,
      clearOverlayTimeout,
      verifyCheckout,
      openHostedCheckout,
      refreshProfile,
    ]
  );

  const openTopUpModal = useCallback((options?: TopUpModalOptions) => {
    setModalOptions(options || {});
    setModalOpen(true);
  }, []);

  // Determine the smallest pack that covers any requested shortfall
  const recommendedPackId = useMemo(() => {
    const needed = modalOptions.minRecommendedMicroUsd;
    if (needed && needed > 0) {
      const match = CREDIT_PACKS.find((p) => p.microUsd >= needed);
      return match?.id || CREDIT_PACKS[CREDIT_PACKS.length - 1].id;
    }
    return "pack_25";
  }, [modalOptions.minRecommendedMicroUsd]);

  const value = useMemo<TopUpContextValue>(
    () => ({
      openTopUpModal,
      startOverlayCheckout,
      verifyCheckout,
      checkingOutPackId,
      verifyingCheckoutId,
    }),
    [
      openTopUpModal,
      startOverlayCheckout,
      verifyCheckout,
      checkingOutPackId,
      verifyingCheckoutId,
    ]
  );

  return (
    <TopUpContext.Provider value={value}>
      {children}

      {/* Quick Top-Up Pack Selector Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !checkingOutPackId) {
              setModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="topup-modal-title"
            className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl space-y-5"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                    <Wallet className="h-4 w-4" />
                  </div>
                  <h2
                    id="topup-modal-title"
                    className="text-lg font-semibold text-white"
                  >
                    Top Up Prepaid Credits
                  </h2>
                </div>
                <p className="text-xs text-zinc-400">
                  {modalOptions.reason ||
                    "Select a credit pack to complete payment securely right inside the app."}
                </p>
              </div>
              <button
                type="button"
                disabled={checkingOutPackId !== null}
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white cursor-pointer disabled:opacity-50"
                aria-label="Close top-up modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Balance & Shortfall Summary */}
            {user && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-zinc-400">Current Balance:</span>
                  <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                    {formatMicroUsd(user.balanceMicroUsd)}
                  </span>
                </div>
                {modalOptions.minRecommendedMicroUsd &&
                modalOptions.minRecommendedMicroUsd > 0 ? (
                  <div className="flex items-center gap-1.5 text-amber-300">
                    <span>
                      Minimum needed to continue:{" "}
                      <strong className="font-mono">
                        {formatMicroUsd(modalOptions.minRecommendedMicroUsd)}
                      </strong>
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-zinc-400">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Instant in-app checkout • No page redirect</span>
                  </div>
                )}
              </div>
            )}

            {/* Credit Pack Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CREDIT_PACKS.map((pack) => {
                const isRecommended = pack.id === recommendedPackId;
                const isLoading = checkingOutPackId === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={checkingOutPackId !== null}
                    onClick={() =>
                      void startOverlayCheckout(pack.id, {
                        onSuccess: modalOptions.onSuccess,
                      })
                    }
                    className={`group text-left rounded-xl border p-4 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                      isRecommended
                        ? "border-emerald-500/60 bg-emerald-500/8 hover:border-emerald-400"
                        : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        {pack.label}
                      </span>
                      {isRecommended && (
                        <Badge variant="emerald">
                          {modalOptions.minRecommendedMicroUsd
                            ? "Recommended"
                            : "Popular"}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="text-2xl font-mono font-bold text-emerald-400 tabular-nums">
                        ${pack.usd}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-300 group-hover:text-emerald-300">
                        {isLoading ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Opening...
                          </>
                        ) : (
                          <>
                            <CreditCard className="h-3.5 w-3.5" />
                            Pay now
                          </>
                        )}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-zinc-400">
                      {pack.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Security & MoR Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-[11px] text-zinc-500">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80 shrink-0" />
                <span>
                  Secured by Creem Merchant of Record • Applicable tax calculated
                  at checkout •{" "}
                  <Link href="/terms" className="text-zinc-400 hover:text-zinc-200 underline">
                    Terms
                  </Link>{" "}
                  &amp;{" "}
                  <Link href="/refunds" className="text-zinc-400 hover:text-zinc-200 underline">
                    Refund Policy
                  </Link>
                </span>
              </div>
              <div className="flex items-center gap-1 text-zinc-400">
                <Lock className="h-3 w-3" />
                <span>Server-verified</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </TopUpContext.Provider>
  );
}

export function useTopUp() {
  const ctx = useContext(TopUpContext);
  if (!ctx) {
    throw new Error("useTopUp must be used inside TopUpProvider");
  }
  return ctx;
}
