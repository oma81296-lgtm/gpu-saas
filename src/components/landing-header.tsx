"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { LaunchGpuButton } from "@/components/launch-gpu-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

export interface LandingHeaderProps {
  docsHref: string;
  docsExternal: boolean;
}

export function LandingHeader({ docsHref, docsExternal }: LandingHeaderProps) {
  const { user, loading } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinkClass = cn(buttonVariants({ variant: "ghost", size: "sm" }));
  const mobileLinkClass = cn(
    buttonVariants({ variant: "ghost", size: "default" }),
    "w-full justify-start"
  );

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <BrandLogo href="/" size="md" wordmarkClassName="[&>span]:text-lg" />

        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-1"
        >
          <Link href="/browse" className={navLinkClass}>
            Live GPUs
          </Link>
          <Link href="#pricing" className={navLinkClass}>
            Pricing
          </Link>
          <Link href="#developers" className={navLinkClass}>
            API &amp; MCP
          </Link>
          {docsExternal ? (
            <a href={docsHref} className={navLinkClass}>
              Docs
            </a>
          ) : (
            <Link href={docsHref} className={navLinkClass}>
              Docs
            </Link>
          )}
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          {!loading && !user && (
            <Link
              href="/login"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Sign in
            </Link>
          )}
          <LaunchGpuButton />
          <ThemeToggle />
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="landing-mobile-nav"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-300 transition-colors hover:border-emerald-500/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 cursor-pointer"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Menu className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          id="landing-mobile-nav"
          aria-label="Mobile navigation"
          className="border-t border-zinc-800/80 bg-zinc-950/95 px-4 py-3 space-y-1 md:hidden"
        >
          <Link
            href="/browse"
            onClick={() => setMobileOpen(false)}
            className={mobileLinkClass}
          >
            Live GPUs
          </Link>
          <Link
            href="#pricing"
            onClick={() => setMobileOpen(false)}
            className={mobileLinkClass}
          >
            Pricing
          </Link>
          <Link
            href="#developers"
            onClick={() => setMobileOpen(false)}
            className={mobileLinkClass}
          >
            API &amp; MCP
          </Link>
          {docsExternal ? (
            <a
              href={docsHref}
              onClick={() => setMobileOpen(false)}
              className={mobileLinkClass}
            >
              Docs
            </a>
          ) : (
            <Link
              href={docsHref}
              onClick={() => setMobileOpen(false)}
              className={mobileLinkClass}
            >
              Docs
            </Link>
          )}
          <div className="flex flex-col gap-2 pt-2 border-t border-zinc-800/80">
            {!loading && !user && (
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className={cn(
                  buttonVariants({ variant: "outline", size: "default" }),
                  "w-full"
                )}
              >
                Sign in
              </Link>
            )}
            <LaunchGpuButton size="default" className="w-full" />
          </div>
        </nav>
      )}
    </header>
  );
}
