import { DocsLayout } from "fumadocs-ui/layouts/notebook";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { DocsSidebarToggle } from "@/components/docs-sidebar-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { getDocsHost, getMainAppHref } from "@/lib/domains";
import { source } from "@/lib/source";

export default function DocsRootLayout({ children }: { children: ReactNode }) {
  const docsHomeUrl = getDocsHost() ? "/" : "/docs";
  const consoleHref = getMainAppHref("/console").href;
  const marketplaceHref = getMainAppHref("/marketplace").href;
  const apiKeysHref = getMainAppHref("/api-keys").href;

  return (
    <RootProvider theme={{ enabled: false }}>
      <DocsLayout
        tree={source.getPageTree()}
        containerProps={{
          className:
            "[--fd-layout-width:100%] [&_#nd-subnav_button[data-collapsed]]:hidden",
        }}
        sidebar={{
          className: "md:bg-fd-card md:border-e",
        }}
        themeSwitch={{
          component: <ThemeToggle />,
        }}
        nav={{
          mode: "top",
          title: (
            <BrandLogo
              size="xs"
              suffix={
                <>
                  <span className="text-fd-muted-foreground/60 font-normal">|</span>
                  <span className="text-fd-muted-foreground font-medium">Docs</span>
                </>
              }
            />
          ),
          children: <DocsSidebarToggle />,
          url: docsHomeUrl,
        }}
        links={[
          {
            text: "Console",
            url: consoleHref,
          },
          {
            text: "Live GPUs",
            url: marketplaceHref,
          },
          {
            text: "API Keys",
            url: apiKeysHref,
          },
        ]}
      >
        {children}
      </DocsLayout>
    </RootProvider>
  );
}
