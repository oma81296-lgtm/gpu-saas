"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  Bell,
  ExternalLink,
  Layers,
  LifeBuoy,
  LogOut,
  Megaphone,
  ShieldCheck,
  Sliders,
  Users,
} from "lucide-react";
import { BRAND } from "@/lib/brand";
import { getMainAppHref } from "@/lib/domains";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/auth-provider";
import { BrandMark, BrandWordmark } from "@/components/brand-logo";
import { UserProfileMenu } from "@/components/user-profile-menu";
import { Badge, Button } from "@/components/ui/primitives";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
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
} from "@/components/ui/sidebar";

export type AdminTabKey =
  | "overview"
  | "support"
  | "pricing"
  | "templates"
  | "users"
  | "notifications"
  | "alerts";

interface AdminNavItem {
  key: AdminTabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_NAV_GROUPS: { label: string; items: AdminNavItem[] }[] = [
  {
    label: "Operations",
    items: [
      { key: "overview", label: "Overview", icon: Activity },
      { key: "support", label: "Support Desk", icon: LifeBuoy },
      { key: "users", label: "Users & Credits", icon: Users },
    ],
  },
  {
    label: "Catalog & Pricing",
    items: [
      { key: "pricing", label: "Pricing Rules", icon: Sliders },
      { key: "templates", label: "Templates", icon: Layers },
    ],
  },
  {
    label: "Communications",
    items: [
      { key: "notifications", label: "Notifications", icon: Megaphone },
      { key: "alerts", label: "Alerts & Bots", icon: Bell },
    ],
  },
];

const TAB_LABELS: Record<AdminTabKey, string> = {
  overview: "Overview",
  support: "Support Desk",
  pricing: "Pricing Rules",
  templates: "Templates",
  users: "Users & Credits",
  notifications: "Notifications",
  alerts: "Alerts & Bots",
};

export function AdminShell({
  activeTab,
  onTabChange,
  supportUnread = 0,
  children,
}: {
  activeTab: AdminTabKey;
  onTabChange: (tab: AdminTabKey) => void;
  supportUnread?: number;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, loading, mfaRequired, logout, configured, refreshProfile } =
    useAuth();
  const mainAppLink = getMainAppHref("/console");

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
      router.replace("/mfa-challenge?next=%2F");
    }
  }, [loading, mfaRequired, router]);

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
                  onClick={() => onTabChange("overview")}
                  tooltip={`${BRAND.name} Admin`}
                  className="hover:bg-zinc-900 group-data-[collapsible=icon]:mx-auto cursor-pointer"
                >
                  <BrandMark className="size-7!" />
                  <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                    <BrandWordmark className="text-sm" />
                    <span className="truncate text-[11px] font-medium text-violet-400">
                      Operations Suite
                    </span>
                  </div>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <SidebarTrigger className="shrink-0 text-zinc-400 hover:text-white" />
          </div>
        </SidebarHeader>

        <SidebarContent className="py-2">
          {ADMIN_NAV_GROUPS.map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-zinc-500">
                {group.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.key;
                    const badgeCount =
                      item.key === "support" ? supportUnread : 0;
                    return (
                      <SidebarMenuItem key={item.key}>
                        <SidebarMenuButton
                          onClick={() => onTabChange(item.key)}
                          isActive={active}
                          tooltip={item.label}
                          className={cn(
                            "cursor-pointer",
                            active
                              ? "bg-violet-500/20 text-violet-200 font-medium"
                              : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
                          )}
                        >
                          <Icon />
                          <span className="flex-1">{item.label}</span>
                          {badgeCount > 0 && (
                            <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-500 px-1.5 text-[10px] font-bold text-zinc-950 dark:text-white">
                              {badgeCount}
                            </span>
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>

        <SidebarFooter className="border-t border-zinc-800/80 p-2 space-y-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                render={
                  mainAppLink.external ? (
                    <a
                      href={mainAppLink.href}
                      rel="noopener noreferrer"
                    />
                  ) : (
                    <Link href={mainAppLink.href} />
                  )
                }
                tooltip="Open User Console"
                className="text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
              >
                <ExternalLink />
                <span>User Console</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>

          {user ? (
            <div className="flex items-center justify-between gap-2 px-1 group-data-[collapsible=icon]:justify-center">
              <div className="min-w-0 group-data-[collapsible=icon]:hidden">
                <div className="truncate text-xs font-medium text-zinc-200">
                  {user.name || "Administrator"}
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
                  router.push("/login?next=%2F");
                }}
                title="Sign out"
              >
                <LogOut className="h-4 w-4 text-zinc-400" />
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 group-data-[collapsible=icon]:hidden">
              <Link href="/login?next=%2F">
                <Button variant="secondary" size="sm" className="w-full">
                  Sign in
                </Button>
              </Link>
            </div>
          )}
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <SidebarInset className="bg-zinc-950 text-zinc-100">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <SidebarTrigger className="text-zinc-400 hover:text-white md:hidden" />
            <Separator
              orientation="vertical"
              className="h-4 bg-zinc-700 data-vertical:self-center md:hidden"
            />
            <Breadcrumb>
              <BreadcrumbList className="flex-nowrap">
                <BreadcrumbItem className="hidden sm:inline-flex">
                  <span className="inline-flex items-center gap-1.5 text-violet-300 font-medium">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Admin Portal
                  </span>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden sm:inline-flex" />
                <BreadcrumbItem className="min-w-0">
                  <BreadcrumbPage className="truncate font-medium">
                    {TAB_LABELS[activeTab]}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>

          <div className="flex items-center gap-2.5">
            <Badge variant="violet" className="hidden sm:inline-flex">
              Operator
            </Badge>
            <UserProfileMenu />
          </div>
        </header>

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
