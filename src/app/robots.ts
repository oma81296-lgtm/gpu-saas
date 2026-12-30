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
        "/pods",
        "/pods/",
        "/volumes",
        "/backups",
        "/ssh-keys",
        "/api-keys",
        "/tickets",
        "/usage",
        "/my-apps",
        "/mfa-challenge",
        "/auth/",
        "/oauth/",
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
        "/verify-email",
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
