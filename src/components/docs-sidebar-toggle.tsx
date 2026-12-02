"use client";

import { useSidebar } from "fumadocs-ui/components/sidebar/base";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

export function DocsSidebarToggle() {
  const { collapsed, setCollapsed } = useSidebar();

  return (
    <button
      type="button"
      aria-label={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
      title={collapsed ? "Expand sidebar (Ctrl+B)" : "Collapse sidebar (Ctrl+B)"}
      onClick={() => setCollapsed((prev) => !prev)}
      className="ms-2 inline-flex size-8 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-accent-foreground max-md:hidden"
    >
      {collapsed ? (
        <PanelLeftOpen className="size-4" />
      ) : (
        <PanelLeftClose className="size-4" />
      )}
    </button>
  );
}
