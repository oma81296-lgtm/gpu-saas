"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Menu, X } from "lucide-react";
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

interface MenuItem {
  title: string;
  description: string;
  href: string;
  external?: boolean;
  plainAnchor?: boolean;
}

type MenuKey = "products" | "gpus" | "developers" | "resources";

interface MenuGroup {
  key: MenuKey;
  label: string;
  items: MenuItem[];
}

function buildMenuGroups(docsHref: string, docsExternal: boolean): MenuGroup[] {
  return [
    {
      key: "products",
      label: "Products",
      items: [
        {
          title: "On-Demand GPU Pods",
          description: "Dedicated Secure-tier NVIDIA pods, billed per second",
          href: "/browse",
        },
      ],
    },
    {
      key: "gpus",
      label: "GPUs",
      items: [
        {
          title: "NVIDIA B300 & B200",
          description: "Blackwell Ultra (288 GB) & B200 (180 GB) silicon",
          href: "/gpus/b200",
        },
        {
          title: "NVIDIA H200",
          description: "141 GB HBM3e for high-memory inference",
          href: "/gpus/h200",
        },
        {
          title: "NVIDIA H100",
          description: "80 GB datacenter GPUs for training & serving",
          href: "/gpus/h100",
        },
        {
          title: "RTX PRO 6000 Blackwell",
          description: "96 GB ECC GDDR7 Server, Max-Q & Workstation",
          href: "/gpus/rtx-pro-6000-blackwell-server-edition",
        },
        {
          title: "RTX 5090 & 4090",
          description: "High-value GPUs for fine-tuning & ComfyUI",
          href: "/gpus/rtx-5090",
        },
        {
          title: "All 14 Cloud GPUs",
          description: "Compare specs, VRAM & live hourly rates",
          href: "/gpus",
        },
      ],
    },
    {
      key: "developers",
      label: "Developers",
      items: [
        {
          title: "Remote MCP Server",
          description: "Control GPUs directly from Claude & Cursor",
          href: "/mcp",
        },
        {
          title: "Documentation",
          description: "Guides, quickstarts & MCP integration docs",
          href: docsHref,
          external: docsExternal,
        },
        {
          title: "llms.txt",
          description: "Machine-readable documentation for AI agents",
          href: "/llms.txt",
          plainAnchor: true,
        },
      ],
    },
    {
      key: "resources",
      label: "Resources",
      items: [
        {
          title: "Compare GPU Clouds",
          description: "VoltGPU vs RunPod, Vast.ai, Lambda, Modal & AWS",
          href: "/compare",
        },
        {
          title: "FAQ",
          description: "Prepaid billing, $0 auto-stop & persistence",
          href: "/#faq",
        },
        {
          title: "Support Portal",
          description: "Open and track engineering support tickets",
          href: "/tickets",
        },
        {
          title: "Billing & Credits",
          description: "Prepaid wallet balance & per-second ledger",
          href: "/billing",
        },
        {
          title: "Refund Policy",
          description: "Clear prepaid credit & MoR billing terms",
          href: "/refunds",
        },
      ],
    },
  ];
}

export function LandingHeader({ docsHref, docsExternal }: LandingHeaderProps) {
  const { user, loading } = useAuth();
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<MenuKey | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const menuGroups = buildMenuGroups(docsHref, docsExternal);

  function cancelCloseTimer() {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function scheduleClose() {
    cancelCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setOpenMenu(null);
    }, 120);
  }

  function handleOpenMenu(key: MenuKey) {
    cancelCloseTimer();
    setOpenMenu(key);
  }

  useEffect(() => {
    return () => cancelCloseTimer();
  }, []);

  useEffect(() => {
    if (!mobileOpen && !openMenu) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMobileOpen(false);
        setOpenMenu(null);
      }
    }
    function handlePointerDown(e: MouseEvent) {
      if (
        headerRef.current &&
        e.target instanceof Node &&
        !headerRef.current.contains(e.target)
      ) {
        setMobileOpen(false);
        setOpenMenu(null);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [mobileOpen, openMenu]);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <BrandLogo href="/" size="md" wordmarkClassName="[&>span]:text-lg" />

        {/* Desktop Mega-Menu Navigation */}
        <nav
          aria-label="Main navigation"
          className="hidden md:flex items-center gap-1"
          onMouseLeave={scheduleClose}
        >
          {menuGroups.map((group) => {
            const isOpen = openMenu === group.key;
            return (
              <div
                key={group.key}
                className="relative"
                onMouseEnter={() => handleOpenMenu(group.key)}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-haspopup="true"
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev === group.key ? null : group.key
                    )
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60",
                    isOpen
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-300 hover:bg-zinc-900/60 hover:text-white"
                  )}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-zinc-400 transition-transform duration-150",
                      isOpen && "rotate-180 text-zinc-200"
                    )}
                  />
                </button>

                {isOpen && (
                  <div
                    onMouseEnter={cancelCloseTimer}
                    onMouseLeave={scheduleClose}
                    className={cn(
                      "absolute left-0 top-full z-50 pt-2.5",
                      group.items.length === 1 ? "w-[320px]" : "w-[540px]"
                    )}
                  >
                    <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/95 p-3 shadow-2xl shadow-black/50 backdrop-blur-xl">
                      <div
                        className={cn(
                          "grid gap-1",
                          group.items.length === 1
                            ? "grid-cols-1"
                            : "grid-cols-2"
                        )}
                      >
                        {group.items.map((item) => {
                          const itemClass =
                            "group block rounded-xl px-3.5 py-3 transition-colors hover:bg-zinc-900/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60";
                          const content = (
                            <>
                              <div className="text-sm font-semibold text-white group-hover:text-emerald-300 transition-colors">
                                {item.title}
                              </div>
                              <p className="mt-0.5 text-xs leading-snug text-zinc-400">
                                {item.description}
                              </p>
                            </>
                          );

                          if (item.external || item.plainAnchor) {
                            return (
                              <a
                                key={item.title}
                                href={item.href}
                                onClick={() => setOpenMenu(null)}
                                className={itemClass}
                              >
                                {content}
                              </a>
                            );
                          }

                          return (
                            <Link
                              key={item.title}
                              href={item.href}
                              onClick={() => setOpenMenu(null)}
                              className={itemClass}
                            >
                              {content}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <Link
            href="/pricing"
            onMouseEnter={() => {
              cancelCloseTimer();
              setOpenMenu(null);
            }}
            className="inline-flex items-center rounded-lg px-3 py-2 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-900/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60"
          >
            Pricing
          </Link>
        </nav>

        <div className="hidden md:flex items-center gap-2.5">
          {user ? (
            <LaunchGpuButton />
          ) : (
            !loading && (
              <Link
                href="/login"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                Sign in
              </Link>
            )
          )}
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

      {/* Mobile Collapsible Navigation */}
      {mobileOpen && (
        <nav
          id="landing-mobile-nav"
          aria-label="Mobile navigation"
          className="max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-zinc-800/80 bg-zinc-950/95 px-4 py-3 space-y-1 md:hidden"
        >
          {menuGroups.map((group) => {
            const expanded = mobileSection === group.key;
            return (
              <div key={group.key} className="rounded-xl">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setMobileSection((prev) =>
                      prev === group.key ? null : group.key
                    )
                  }
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer",
                    expanded
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-300 hover:bg-zinc-900/60 hover:text-white"
                  )}
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-zinc-400 transition-transform duration-150",
                      expanded && "rotate-180 text-zinc-200"
                    )}
                  />
                </button>
                {expanded && (
                  <div className="mt-1 space-y-0.5 pl-2 pb-1">
                    {group.items.map((item) => {
                      const cls =
                        "block rounded-lg px-3 py-2 transition-colors hover:bg-zinc-900/80";
                      const inner = (
                        <>
                          <div className="text-sm font-medium text-white">
                            {item.title}
                          </div>
                          <div className="text-xs text-zinc-400">
                            {item.description}
                          </div>
                        </>
                      );
                      if (item.external || item.plainAnchor) {
                        return (
                          <a
                            key={item.title}
                            href={item.href}
                            onClick={() => setMobileOpen(false)}
                            className={cls}
                          >
                            {inner}
                          </a>
                        );
                      }
                      return (
                        <Link
                          key={item.title}
                          href={item.href}
                          onClick={() => setMobileOpen(false)}
                          className={cls}
                        >
                          {inner}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          <Link
            href="/pricing"
            onClick={() => setMobileOpen(false)}
            className="block rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-900/60 hover:text-white"
          >
            Pricing
          </Link>

          <div className="flex flex-col gap-2 pt-3 border-t border-zinc-800/80">
            {user ? (
              <LaunchGpuButton size="default" className="w-full" />
            ) : (
              !loading && (
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    buttonVariants({ variant: "default", size: "default" }),
                    "w-full"
                  )}
                >
                  Sign in
                </Link>
              )
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
