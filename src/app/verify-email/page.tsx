"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MailCheck,
} from "lucide-react";
import { BRAND } from "@/lib/brand";
import {
  getBrowserAccount,
  isAppwriteClientConfigured,
} from "@/lib/appwrite/client";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/primitives";

type VerifyStage = "verifying" | "verified" | "error";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const { refreshProfile } = useAuth();
  const hasStartedRef = useRef(false);

  const [tokens] = useState(() => ({
    userId: searchParams.get("userId")?.trim() || "",
    secret: searchParams.get("secret")?.trim() || "",
  }));

  const hasValidParams = Boolean(tokens.userId && tokens.secret);
  const configured = isAppwriteClientConfigured();
  const canVerify = hasValidParams && configured;

  const [stage, setStage] = useState<VerifyStage>(
    canVerify ? "verifying" : "error"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    !hasValidParams
      ? "This email verification link is incomplete or invalid. Request a new verification email from Account & Security."
      : !configured
        ? "Configure NEXT_PUBLIC_APPWRITE_PROJECT_ID in .env.local first."
        : null
  );

  useEffect(() => {
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    // Immediately scrub userId & secret tokens from the browser URL bar
    try {
      const cleanUrl = new URL(window.location.href);
      if (
        cleanUrl.searchParams.has("userId") ||
        cleanUrl.searchParams.has("secret")
      ) {
        cleanUrl.searchParams.delete("userId");
        cleanUrl.searchParams.delete("secret");
        window.history.replaceState(
          {},
          document.title,
          cleanUrl.pathname + cleanUrl.search
        );
      }
    } catch {
      // Non-fatal
    }

    if (!canVerify) return;

    async function runVerification() {
      try {
        const account = getBrowserAccount();
        await account.updateVerification(tokens.userId, tokens.secret);
        await refreshProfile();
        setStage("verified");
        toast.success("Your email address has been verified!");
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not verify email. The link may have expired.";
        setErrorMessage(msg);
        setStage("error");
        toast.error(msg);
      }
    }

    void runVerification();
  }, [canVerify, refreshProfile, tokens.secret, tokens.userId]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-between px-5 py-6 sm:px-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          href="/console"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Console</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="mx-auto my-auto w-full max-w-md py-10">
        <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-7 shadow-2xl shadow-black/25 backdrop-blur-md space-y-6">
          <div className="flex items-center justify-between">
            <BrandLogo href="/" size="md" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950/70 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
              <MailCheck className="h-3 w-3 text-emerald-400" />
              Email Verification
            </span>
          </div>

          {stage === "verifying" && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400 shrink-0" />
                <div className="space-y-1">
                  <h1 className="text-sm font-semibold text-white">
                    Verifying your email address
                  </h1>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Please wait while we confirm your verification token...
                  </p>
                </div>
              </div>
            </div>
          )}

          {stage === "verified" && (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div className="space-y-1">
                  <h1 className="text-sm font-semibold text-white">
                    Email verified
                  </h1>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Your email address is now verified on your {BRAND.name}{" "}
                    account.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <Link href="/console" className="block w-full">
                  <Button type="button" className="w-full h-10">
                    <span>Go to Console</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/account" className="block w-full">
                  <Button type="button" variant="outline" className="w-full h-10">
                    <span>Account &amp; Security</span>
                  </Button>
                </Link>
              </div>
            </div>
          )}

          {stage === "error" && (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                <div className="space-y-1">
                  <h1 className="text-sm font-semibold text-white">
                    Verification failed
                  </h1>
                  <p className="text-xs text-red-400/90 leading-relaxed">
                    {errorMessage}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <Link href="/account" className="block w-full">
                  <Button type="button" className="w-full h-10">
                    <span>Request a new verification link</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/login" className="block w-full">
                  <Button type="button" variant="outline" className="w-full h-10">
                    <span>Back to Sign in</span>
                  </Button>
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl items-center justify-between text-[11px] text-zinc-500">
        <span>© {new Date().getFullYear()} {BRAND.name}</span>
        <Link href="/console" className="hover:text-zinc-300 transition-colors">
          Console
        </Link>
      </footer>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center gap-2 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          <span>Verifying email...</span>
        </div>
      }
    >
      <VerifyEmailInner />
    </Suspense>
  );
}
