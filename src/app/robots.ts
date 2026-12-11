import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = BRAND.appUrl.replace(/\/$/, "");

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin",
        "/console",
        "/billing",
        "/account",
        "/pods/",
        "/volumes",
        "/backups",
        "/ssh-keys",
        "/api-keys",
        "/tickets",
        "/usage",
        "/mfa-challenge",
        "/auth/",
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
