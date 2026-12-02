"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArchiveRestore,
  BarChart3,
  BookOpen,
  Cpu,
  CreditCard,
  HardDrive,
  KeyRound,
  KeySquare,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Plus,
  Server,
  Wallet,
} from "lucide-react";
import { BRAND, formatMicroUsd } from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import { cn } from "@/lib/utils";
import { useAuth } from "./auth-provider";
import { useTopUp } from "./topup-provider";
import { BrandMark, BrandWordmark } from "./brand-logo";
import { NotificationBar } from "./notification-bar";
import { UserProfileMenu } from "./user-profile-menu";
import { Badge, Button } from "./ui/primitives";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "./ui/breadcrumb";
import { Separator } from "./ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "./ui/sidebar";

const CONSOLE_NAV = [
  { href: "/console", label: "Overview", icon: LayoutDashboard },
];

const COMPUTE_NAV = [
  { href: "/marketplace", label: "GPU Marketplace", icon: Cpu },
  { href: "/pods", label: "My Pods", icon: Server },
];

const STORAGE_NAV = [
  { href: "/volumes", label: "Volumes", icon: HardDrive },
  { href: "/backups", label: "Backups", icon: ArchiveRestore },
];

const DEVELOPERS_NAV = [
  { href: "/api-keys", label: "API Keys", icon: KeySquare },
  { href: "/ssh-keys", label: "SSH Keys", icon: KeyRound },
  { href: "/docs", label: "Documentation", icon: BookOpen },
];

const BILLING_NAV = [
  { href: "/usage", label: "Usage", icon: BarChart3 },
  { href: "/billing", label: "Billing & Credits", icon: CreditCard },
  { href: "/support", label: "Support", icon: LifeBuoy },
];

export interface ConsoleBreadcrumbItem {
  label: string;
  href?: string;
}

const ROUTE_BREADCRUMBS: Record<string, { section?: string; title: string }> = {
  ...Object.fromEntries(
    CONSOLE_NAV.map((item) => [item.href, { title: item.label }])
  ),
  ...Object.fromEntries(
    COMPUTE_NAV.map((item) => [
      item.href,
      { section: "Compute", title: item.label },
    ])
  ),
  ...Object.fromEntries(
    STORAGE_NAV.map((item) => [
      item.href,
      { section: "Storage", title: item.label },
    ])
  ),
  ...Object.fromEntries(
    DEVELOPERS_NAV.map((item) => [
      item.href,
      { section: "Developers", title: item.label },
    ])
  ),
  ...Object.fromEntries(
    BILLING_NAV.map((item) => [
      item.href,
      { section: "Billing & Support", title: item.label },
    ])
  ),
  "/account": { title: "Account & Security" },
  "/admin": { section: "Operator", title: "Operations Suite" },
};

export function AppShell({
  children,
  breadcrumbs,
}: {
  children: React.ReactNode;
  breadcrumbs?: ConsoleBreadcrumbItem[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, mfaRequired, logout, configured, refreshProfile } = useAuth();
  const { openTopUpModal } = useTopUp();
  const docsLink = getDocsHref("/");

  React.useEffect(() => {
    const onSupportUpdated = () => {
      void refreshProfile();
    };
    window.addEventListener("voltgpu:support-updated", onSupportUpdated);
    return () =>
      window.removeEventListener("voltgpu:support-updated", onSupportUpdated);
  }, [refreshProfile]);

  React.useEffect(() => {
    if (!loading && mfaRequired) {
      router.replace(
        pathname && pathname !== "/console"
          ? `/mfa-challenge?next=${encodeURIComponent(pathname)}`
          : "/mfa-challenge"
      );
    }
  }, [loading, mfaRequired, pathname, router]);

  const runwayHours =
    user && user.burnRateHrMicroUsd > 0
      ? user.balanceMicroUsd / user.burnRateHrMicroUsd
      : null;

  const resolvedBreadcrumbs = React.useMemo<ConsoleBreadcrumbItem[]>(() => {
    if (breadcrumbs && breadcrumbs.length > 0) {
      return breadcrumbs;
    }

    const match = Object.entries(ROUTE_BREADCRUMBS).find(([prefix]) =>
      pathname.startsWith(prefix)
    )?.[1];

    const items: ConsoleBreadcrumbItem[] = [
      { label: "Console", href: "/console" },
    ];

    if (match?.section) {
      items.push({ label: match.section });
    }

    items.push({ label: match?.title || "Overview" });
    return items;
  }, [breadcrumbs, pathname]);

  return (
    <SidebarProvider>
      <Sidebar
        collapsible="icon"
        className="border-r border-zinc-800/90 bg-zinc-950"
      >
        <SidebarHeader className="border-b border-zinc-800/80 p-2 py-3">
          <div className="flex items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-2">
            <SidebarMenu className="min-w-0 flex-1 group-data-[collapsible=icon]:w-auto">
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="lg"
                  render={<Link href="/console" />}
                  tooltip={BRAND.name}
                  className="hover:bg-zinc-900 group-data-[collapsible=icon]:mx-auto"
                >
                  <BrandMark className="size-7!" />
                  <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                    <BrandWordmark className="text-sm" />
                    <span className="truncate text-[11px] font-medium text-emerald-400">
                      Secure GPU Cloud
                    </span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <SidebarTrigger className="shrink-0 text-zinc-400 hover:text-white" />
          </div>
        </SidebarHeader>

        <SidebarContent className="py-2">
          <SidebarGroup>
            <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-zinc-500">
              Console
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {CONSOLE_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link href={item.href} />}
                        isActive={active}
                        tooltip={item.label}
                        className={cn(
                          active
                            ? "bg-emerald-500/15 text-emerald-300 font-medium"
                            : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
                        )}
                      >
                        <Icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-zinc-500">
              Compute
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {COMPUTE_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link href={item.href} />}
                        isActive={active}
                        tooltip={item.label}
                        className={cn(
                          active
                            ? "bg-emerald-500/15 text-emerald-300 font-medium"
                            : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
                        )}
                      >
                        <Icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-zinc-500">
              Storage
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {STORAGE_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link href={item.href} />}
                        isActive={active}
                        tooltip={item.label}
                        className={cn(
                          active
                            ? "bg-emerald-500/15 text-emerald-300 font-medium"
                            : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
                        )}
                      >
                        <Icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-zinc-500">
              Developers
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {DEVELOPERS_NAV.map((item) => {
                  const Icon = item.icon;
                  const isDocs = item.href === "/docs";
                  const active = !isDocs && pathname.startsWith(item.href);
                  const renderEl =
                    isDocs && docsLink.external ? (
                      <a href={docsLink.href} />
                    ) : (
                      <Link href={isDocs ? docsLink.href : item.href} />
                    );
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={renderEl}
                        isActive={active}
                        tooltip={item.label}
                        className={cn(
                          active
                            ? "bg-emerald-500/15 text-emerald-300 font-medium"
                            : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
                        )}
                      >
                        <Icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-zinc-500">
              Billing &amp; Support
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {BILLING_NAV.map((item) => {
                  const Icon = item.icon;
                  const active = pathname.startsWith(item.href);
                  const unreadSupport =
                    item.href === "/support" ? user?.unreadSupportCount || 0 : 0;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link href={item.href} />}
                        isActive={active}
                        tooltip={item.label}
                        className={cn(
                          active
                            ? "bg-emerald-500/15 text-emerald-300 font-medium"
                            : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
                        )}
                      >
                        <Icon />
                        <span className="flex-1">{item.label}</span>
                        {unreadSupport > 0 && (
                          <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold text-zinc-950">
                            {unreadSupport}
                          </span>
                        )}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-zinc-800/80 p-2 space-y-2">
          {user ? (
            <>
              <Link
                href="/billing"
                className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs hover:border-emerald-500/40 transition-colors group-data-[collapsible=icon]:hidden"
              >
                <div className="flex items-center gap-2 text-zinc-400">
                  <Wallet className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Credits</span>
                </div>
                <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                  {formatMicroUsd(user.balanceMicroUsd)}
                </span>
              </Link>
              <div className="flex items-center justify-between gap-2 px-1 group-data-[collapsible=icon]:justify-center">
                <div className="min-w-0 group-data-[collapsible=icon]:hidden">
                  <div className="truncate text-xs font-medium text-zinc-200">
                    {user.name || "Account"}
                  </div>
                  <div className="truncate text-[11px] text-zinc-500">
                    {user.email}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={async () => {
                    await logout();
                    router.push("/login");
                  }}
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4 text-zinc-400" />
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-2 group-data-[collapsible=icon]:hidden">
              <Link href="/login">
                <Button variant="secondary" size="sm" className="w-full">
                  Sign in
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm" className="w-full">
                  Get Started
                </Button>
              </Link>
            </div>
          )}
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <SidebarInset className="bg-zinc-950 text-zinc-100">
        {/* Console Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <SidebarTrigger className="text-zinc-400 hover:text-white md:hidden" />
            <Separator
              orientation="vertical"
              className="h-4 bg-zinc-700 data-vertical:self-center md:hidden"
            />
            <Breadcrumb>
              <BreadcrumbList className="flex-nowrap">
                {resolvedBreadcrumbs.map((crumb, index) => {
                  const isLast = index === resolvedBreadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.label}-${index}`}>
                      {index > 0 && (
                        <BreadcrumbSeparator className="hidden sm:inline-flex" />
                      )}
                      <BreadcrumbItem
                        className={cn(
                          !isLast && "hidden sm:inline-flex",
                          isLast && "min-w-0"
                        )}
                      >
                        {isLast ? (
                          <BreadcrumbPage className="truncate font-medium">
                            {crumb.label}
                          </BreadcrumbPage>
                        ) : crumb.href ? (
                          <BreadcrumbLink render={<Link href={crumb.href} />}>
                            {crumb.label}
                          </BreadcrumbLink>
                        ) : (
                          <span>{crumb.label}</span>
                        )}
                      </BreadcrumbItem>
                    </React.Fragment>
                  );
                })}
              </BreadcrumbList>
            </Breadcrumb>
          </div>

          <div className="flex items-center gap-2.5">
            {user && (
              <div className="hidden sm:flex items-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs overflow-hidden">
                <Link
                  href="/billing"
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-zinc-800/70 transition-colors"
                >
                  <span className="text-zinc-400">Balance</span>
                  <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                    {formatMicroUsd(user.balanceMicroUsd)}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => openTopUpModal()}
                  className="flex items-center gap-1 border-l border-zinc-800 bg-emerald-500/10 px-2.5 py-1.5 font-medium text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition-colors cursor-pointer"
                  title="Quick Top Up"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Top Up</span>
                </button>
              </div>
            )}
            <UserProfileMenu />
          </div>
        </header>

        {user && runwayHours !== null && runwayHours < 0.25 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-200 sm:px-6">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
              <span>
                Low credit runway ({Math.max(0, Math.round(runwayHours * 60))}{" "}
                min left). Running pods auto-stop at $0.00.
              </span>
            </div>
            <Button
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={() =>
                openTopUpModal({
                  reason:
                    "Top up now to keep your active GPU pods running without interruption.",
                })
              }
            >
              Top Up Now
            </Button>
          </div>
        )}

        <NotificationBar />

        {!configured && (
          <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-200">
            Appwrite credentials are not configured in <code>.env.local</code> yet.
          </div>
        )}

        <main className="w-full flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
