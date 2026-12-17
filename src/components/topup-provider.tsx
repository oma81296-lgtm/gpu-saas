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
import { toast } from "sonner";
import {
  ExternalLink,
  Loader2,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import {
  MICRO_USD_PER_USD,
  TOPUP_DEFAULT_USD,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  TOPUP_PRESETS,
  formatMicroUsd,
  formatUsd,
} from "@/lib/brand";
import {
  PAYMENT_PROVIDERS,
  getActivePaymentProviderInfo,
  isTrustedCheckoutUrl,
  type PaymentProvider,
} from "@/lib/payment-provider";
import { useAuth } from "./auth-provider";
import { Badge, Button } from "./ui/primitives";
import { trackWhopEvent } from "./whop-pixel";

export interface TopUpModalOptions {
  /** Optional shortfall/minimum micro-USD needed (e.g., from DeployDrawer) to pre-fill the amount. */
  minRecommendedMicroUsd?: number;
  /** Optional short context line shown in the modal header. */
  reason?: string;
}

export interface VerifyCheckoutOptions {
  provider?: PaymentProvider;
  onSuccess?: (newBalanceMicroUsd: number) => void;
}

interface TopUpContextValue {
  openTopUpModal: (options?: TopUpModalOptions) => void;
  startHostedCheckout: (amountUsd: number) => Promise<void>;
  verifyCheckout: (
    checkoutId: string,
    options?: VerifyCheckoutOptions
  ) => Promise<void>;
  isCheckingOut: boolean;
  verifyingCheckoutId: string | null;
}

const TopUpContext = createContext<TopUpContextValue | null>(null);

const PENDING_CHECKOUT_STORAGE_KEY = "voltgpu:pending-checkout";
const LAST_CHECKOUT_SESSION_KEY = "voltgpu:last-checkout-session";
const PENDING_CHECKOUT_TTL_MS = 15 * 60 * 1000;

interface PendingCheckoutRecord {
  checkoutId: string;
  provider?: PaymentProvider;
  savedAt: number;
}

function saveLastCheckoutSession(checkoutId: string, provider: PaymentProvider): void {
  try {
    sessionStorage.setItem(
      LAST_CHECKOUT_SESSION_KEY,
      JSON.stringify({ checkoutId, provider, savedAt: Date.now() })
    );
  } catch {
    // ignore storage quota / private mode errors
  }
}

export function consumeLastCheckoutSession(
  expectedProvider?: PaymentProvider
): { checkoutId: string; provider: PaymentProvider } | null {
  try {
    const raw = sessionStorage.getItem(LAST_CHECKOUT_SESSION_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(LAST_CHECKOUT_SESSION_KEY);
    const parsed = JSON.parse(raw) as Partial<{
      checkoutId: string;
      provider: PaymentProvider;
      savedAt: number;
    }>;
    if (
      typeof parsed.checkoutId !== "string" ||
      !parsed.checkoutId.trim() ||
      (parsed.provider !== "kelviq" && parsed.provider !== "whop") ||
      typeof parsed.savedAt !== "number"
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > PENDING_CHECKOUT_TTL_MS) {
      return null;
    }
    if (expectedProvider && parsed.provider !== expectedProvider) {
      return null;
    }
    return { checkoutId: parsed.checkoutId, provider: parsed.provider };
  } catch {
    return null;
  }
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
      provider:
        parsed.provider === "kelviq" || parsed.provider === "whop"
          ? parsed.provider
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

function computeInitialAmount(minRecommendedMicroUsd?: number): number {
  if (minRecommendedMicroUsd && minRecommendedMicroUsd > 0) {
    const neededUsd = Math.ceil(minRecommendedMicroUsd / MICRO_USD_PER_USD);
    return Math.min(TOPUP_MAX_USD, Math.max(TOPUP_MIN_USD, neededUsd));
  }
  return TOPUP_DEFAULT_USD;
}

export function TopUpProvider({ children }: { children: React.ReactNode }) {
  const { user, authFetch, refreshProfile } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [modalOptions, setModalOptions] = useState<TopUpModalOptions>({});
  const [amountInput, setAmountInput] = useState<string>(
    String(TOPUP_DEFAULT_USD)
  );
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [verifyingCheckoutId, setVerifyingCheckoutId] = useState<string | null>(
    null
  );

  const verifyingIdRef = useRef<string | null>(null);

  const parsedAmount = useMemo(() => {
    const trimmed = amountInput.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(num)) return null;
    return num;
  }, [amountInput]);

  const amountError = useMemo(() => {
    if (!amountInput.trim()) return "Enter an amount to continue.";
    if (parsedAmount === null) return "Enter a whole dollar amount (no decimals).";
    if (parsedAmount < TOPUP_MIN_USD) {
      return `Minimum top-up is $${TOPUP_MIN_USD}.`;
    }
    if (parsedAmount > TOPUP_MAX_USD) {
      return `Maximum top-up per checkout is $${TOPUP_MAX_USD.toLocaleString()}.`;
    }
    return null;
  }, [amountInput, parsedAmount]);

  const verifyCheckout = useCallback(
    async (checkoutId: string, options?: VerifyCheckoutOptions) => {
      const cleanId = checkoutId.trim();
      if (!cleanId) return;
      if (verifyingIdRef.current === cleanId) return;

      const activeProviderInfo = options?.provider
        ? PAYMENT_PROVIDERS[options.provider]
        : getActivePaymentProviderInfo();

      verifyingIdRef.current = cleanId;
      setVerifyingCheckoutId(cleanId);
      savePendingCheckout({
        checkoutId: cleanId,
        provider: options?.provider,
        savedAt: Date.now(),
      });

      const toastId = toast.loading(
        `Verifying payment with ${activeProviderInfo.name}...`
      );

      try {
        const maxAttempts = 6;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const res = await authFetch("/api/billing/verify", {
            method: "POST",
            body: JSON.stringify({
              checkoutId: cleanId,
              ...(options?.provider ? { provider: options.provider } : {}),
            }),
          });

          const data = (await res.json()) as {
            status?: string;
            credited?: boolean;
            addedMicroUsd?: number;
            amountUsd?: number;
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

  // Resume any pending hosted checkout verification if the page was refreshed mid-verification
  useEffect(() => {
    if (!user) return;
    const pending = loadPendingCheckout();
    if (!pending) return;
    void verifyCheckout(pending.checkoutId, { provider: pending.provider });
  }, [user, verifyCheckout]);

  const startHostedCheckout = useCallback(
    async (amountUsd: number) => {
      if (!user) {
        toast.error("Please sign in to top up credits.");
        return;
      }
      if (isCheckingOut) return;

      const cleanAmount = Math.trunc(amountUsd);
      if (
        !Number.isInteger(amountUsd) ||
        cleanAmount < TOPUP_MIN_USD ||
        cleanAmount > TOPUP_MAX_USD
      ) {
        toast.error(
          `Enter a whole dollar amount between $${TOPUP_MIN_USD} and $${TOPUP_MAX_USD}.`
        );
        return;
      }

      setIsCheckingOut(true);
      const toastId = toast.loading("Creating secure checkout session...");

      try {
        const res = await authFetch("/api/billing/checkout", {
          method: "POST",
          body: JSON.stringify({ amountUsd: cleanAmount }),
        });

        const data = (await res.json()) as {
          checkoutUrl?: string;
          checkoutId?: string;
          provider?: PaymentProvider;
          error?: string;
        };

        if (!res.ok || !data.checkoutUrl) {
          throw new Error(data.error || "Failed to create checkout session");
        }

        const provider = data.provider || getActivePaymentProviderInfo().id;
        if (!isTrustedCheckoutUrl(data.checkoutUrl, provider)) {
          throw new Error("Blocked untrusted checkout URL.");
        }

        if (data.checkoutId) {
          saveLastCheckoutSession(data.checkoutId, provider);
        }

        const providerName = PAYMENT_PROVIDERS[provider].name;
        if (provider === "whop") {
          trackWhopEvent("initiate_checkout", {
            value: cleanAmount,
            currency: "USD",
          });
        }
        setModalOpen(false);
        toast.loading(`Redirecting to ${providerName} Checkout...`, {
          id: toastId,
        });
        window.location.assign(data.checkoutUrl);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Could not start checkout",
          { id: toastId }
        );
        setIsCheckingOut(false);
      }
    },
    [user, isCheckingOut, authFetch]
  );

  const openTopUpModal = useCallback((options?: TopUpModalOptions) => {
    setModalOptions(options || {});
    setAmountInput(String(computeInitialAmount(options?.minRecommendedMicroUsd)));
    setModalOpen(true);
  }, []);

  const value = useMemo<TopUpContextValue>(
    () => ({
      openTopUpModal,
      startHostedCheckout,
      verifyCheckout,
      isCheckingOut,
      verifyingCheckoutId,
    }),
    [
      openTopUpModal,
      startHostedCheckout,
      verifyCheckout,
      isCheckingOut,
      verifyingCheckoutId,
    ]
  );

  return (
    <TopUpContext.Provider value={value}>
      {children}

      {/* Quick Top-Up Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isCheckingOut) {
              setModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="topup-modal-title"
            className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl space-y-5"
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
                    "Choose a quick preset or enter any custom amount to continue to checkout."}
                </p>
              </div>
              <button
                type="button"
                disabled={isCheckingOut}
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white cursor-pointer disabled:opacity-50"
                aria-label="Close top-up modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick Presets + Custom Amount Form */}
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!amountError && parsedAmount !== null) {
                  void startHostedCheckout(parsedAmount);
                }
              }}
            >
              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-300">
                  Quick Presets
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {TOPUP_PRESETS.map((preset) => {
                    const selected = parsedAmount === preset.usd;
                    return (
                      <button
                        key={preset.usd}
                        type="button"
                        disabled={isCheckingOut}
                        onClick={() => setAmountInput(String(preset.usd))}
                        className={`relative rounded-xl border px-2 py-2.5 text-center font-mono text-sm font-semibold transition-all cursor-pointer disabled:opacity-50 ${
                          selected
                            ? "border-emerald-500 bg-emerald-500/15 text-emerald-300 shadow-xs"
                            : "border-zinc-800 bg-zinc-900/60 text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900"
                        }`}
                      >
                        {preset.label}
                        {"popular" in preset && preset.popular && (
                          <span className="block text-[9px] font-sans font-medium uppercase tracking-wider text-emerald-400/90 mt-0.5">
                            Popular
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="topup-modal-amount"
                    className="text-xs font-medium text-zinc-300"
                  >
                    Custom Amount (USD)
                  </label>
                  <span className="text-[11px] text-zinc-500">
                    ${TOPUP_MIN_USD} – ${TOPUP_MAX_USD.toLocaleString()}
                  </span>
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-base font-semibold text-zinc-400">
                    $
                  </span>
                  <input
                    id="topup-modal-amount"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    disabled={isCheckingOut}
                    value={amountInput}
                    onChange={(e) => {
                      const digitsOnly = e.target.value.replace(/[^\d]/g, "");
                      const maxDigits = Math.max(
                        4,
                        String(TOPUP_MAX_USD).length
                      );
                      setAmountInput(digitsOnly.slice(0, maxDigits));
                    }}
                    placeholder={String(TOPUP_DEFAULT_USD)}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900/70 py-2.5 pl-8 pr-16 font-mono text-lg font-semibold text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40 disabled:opacity-60"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-zinc-500">
                    USD
                  </span>
                </div>
                {amountError ? (
                  <p className="text-xs text-red-400">{amountError}</p>
                ) : (
                  parsedAmount !== null && (
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>
                        Credits added:{" "}
                        <strong className="font-mono text-emerald-400">
                          {formatUsd(parsedAmount, 2)}
                        </strong>
                      </span>
                      <Badge variant="default" className="text-[10px]">
                        100% applied to GPU runtime
                      </Badge>
                    </div>
                  )
                )}
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={isCheckingOut || Boolean(amountError) || parsedAmount === null}
              >
                {isCheckingOut ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Redirecting to Checkout...
                  </>
                ) : (
                  <>
                    Continue to Checkout
                    {parsedAmount !== null && !amountError
                      ? ` — ${formatUsd(parsedAmount, 0)}`
                      : ""}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </>
                )}
              </Button>

              <p className="text-center text-[11px] text-zinc-400">
                All completed credit top-ups are final and non-refundable (except
                verified accidental duplicate charges on the same card).
              </p>
            </form>

            {/* Security & MoR Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-[11px] text-zinc-500">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80 shrink-0" />
                <span>
                  Secured by {getActivePaymentProviderInfo().name} Merchant of
                  Record • Applicable tax calculated at checkout •{" "}
                  <Link href="/terms" className="text-zinc-400 hover:text-zinc-200 underline">
                    Terms
                  </Link>{" "}
                  &amp;{" "}
                  <Link href="/refunds" className="text-zinc-400 hover:text-zinc-200 underline">
                    Refund Policy
                  </Link>
                </span>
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
