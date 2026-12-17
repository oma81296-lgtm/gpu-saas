"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { getActivePaymentProvider } from "@/lib/payment-provider";

declare global {
  interface Window {
    whop?: {
      track: (event: string, data?: Record<string, unknown>) => void;
      setScope: (...accountIds: string[]) => void;
    };
  }
}

const WHOP_ACCOUNT_ID = (process.env.NEXT_PUBLIC_WHOP_ACCOUNT_ID || "").trim();

function isPixelEnabled(): boolean {
  return (
    getActivePaymentProvider() === "whop" &&
    /^biz_[a-zA-Z0-9]+$/.test(WHOP_ACCOUNT_ID)
  );
}

/**
 * Fires a Whop Pixel event when Whop is active and the pixel is configured.
 * Safe no-op otherwise.
 */
export function trackWhopEvent(
  event: string,
  data?: Record<string, unknown>
): void {
  if (typeof window === "undefined" || !isPixelEnabled()) return;
  try {
    window.whop?.track(event, data);
  } catch {
    // never break app UX on analytics errors
  }
}

/**
 * Tracks client-side App Router route changes after the initial `<head>`
 * Whop Pixel script fires the first `whop.track("page")` event.
 */
export function WhopPixel() {
  const pathname = usePathname();
  const isFirstPath = useRef(true);
  const enabled = isPixelEnabled();

  useEffect(() => {
    if (!enabled) return;
    if (isFirstPath.current) {
      isFirstPath.current = false;
      return;
    }
    trackWhopEvent("page");
  }, [pathname, enabled]);

  return null;
}
