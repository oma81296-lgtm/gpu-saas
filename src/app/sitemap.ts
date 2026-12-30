import type { MetadataRoute } from "next";
import { COMPARISON_CATALOG } from "@/lib/comparisons";
import { getDocsHost } from "@/lib/domains";
import { GPU_CATALOG } from "@/lib/gpu-catalog";
import { getCuratedTemplates } from "@/lib/marketplace";
import { getBaseUrl } from "@/lib/seo";
import { source } from "@/lib/source";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getBaseUrl();
  const now = new Date();
  const hasDocsHost = Boolean(getDocsHost());

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${baseUrl}/browse`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/gpus`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/apps`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/pricing`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/mcp`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/compare`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.85,
    },
  ];

  // Dedicated GPU model landing pages (/gpus/[slug])
  const gpuRoutes: MetadataRoute.Sitemap = GPU_CATALOG.map((gpu) => ({
    url: `${baseUrl}/gpus/${gpu.slug}`,
    lastModified: now,
    changeFrequency: "daily" as const,
    priority: 0.85,
  }));

  // Competitor comparison pages (/compare/[slug])
  const compareRoutes: MetadataRoute.Sitemap = COMPARISON_CATALOG.map(
    (item) => ({
      url: `${baseUrl}/compare/${item.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })
  );

  // Dynamic one-click AI app pages (/apps/[slug])
  let appRoutes: MetadataRoute.Sitemap = [];
  try {
    const templates = await getCuratedTemplates();
    appRoutes = templates
      .filter((t) => t.category === "ai_app" && Boolean(t.slug))
      .map((app) => ({
        url: `${baseUrl}/apps/${encodeURIComponent(app.slug!)}`,
        lastModified: now,
        changeFrequency: "weekly" as const,
        priority: 0.85,
      }));
  } catch {
    appRoutes = [];
  }

  // Fumadocs pages (only include on the main sitemap when docs are served on the same origin)
  const docRoutes: MetadataRoute.Sitemap = hasDocsHost
    ? []
    : source.getPages().map((page) => ({
        url: `${baseUrl}${page.url}`,
        lastModified: now,
        changeFrequency: "weekly" as const,
        priority: page.url === "/docs" ? 0.8 : 0.75,
      }));

  const legalRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/terms`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/refunds`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${baseUrl}/aup`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];

  return [
    ...staticRoutes,
    ...gpuRoutes,
    ...compareRoutes,
    ...appRoutes,
    ...docRoutes,
    ...legalRoutes,
  ];
}
