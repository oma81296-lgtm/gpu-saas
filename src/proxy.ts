import { NextRequest, NextResponse } from "next/server";
import {
  getAdminHost,
  getDocsHost,
  getMainHost,
  isLocalHost,
  stripPort,
} from "@/lib/domains";

/**
 * Routes that are allowed directly on the dedicated admin subdomain
 * (e.g. admin.mydomain.com). Everything else redirects to the main app host.
 */
const ADMIN_ALLOWED_PREFIXES = [
  "/admin",
  "/login",
  "/mfa-challenge",
  "/auth/callback",
  "/forgot-password",
  "/reset-password",
  "/api/admin",
  "/api/me",
  "/api/notifications",
];

/**
 * Routes passed through directly on the docs subdomain (e.g. docs.mydomain.com).
 */
const DOCS_PASSTHROUGH_PREFIXES = [
  "/api/search",
  "/llms.txt",
  "/llms-full.txt",
];

/**
 * Main-app routes that should redirect back to the main domain if visited
 * on the docs subdomain.
 */
const MAIN_APP_PREFIXES = [
  "/console",
  "/browse",
  "/marketplace",
  "/pods",
  "/volumes",
  "/backups",
  "/api-keys",
  "/ssh-keys",
  "/usage",
  "/billing",
  "/tickets",
  "/account",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/mfa-challenge",
  "/auth",
  "/oauth",
];

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function buildTargetUrl(
  request: NextRequest,
  targetHost: string,
  pathname: string
): URL {
  const url = request.nextUrl.clone();
  const hasPort = targetHost.includes(":");
  const incomingPort =
    request.headers.get("x-forwarded-port") ||
    request.nextUrl.port ||
    "";

  if (hasPort) {
    const [hostname, port] = targetHost.split(":");
    url.hostname = hostname;
    url.port = port;
  } else {
    url.hostname = targetHost;
    url.port = isLocalHost(targetHost) && incomingPort ? incomingPort : "";
  }

  url.protocol = isLocalHost(targetHost)
    ? "http:"
    : request.headers.get("x-forwarded-proto") === "http"
      ? "http:"
      : "https:";
  url.pathname = pathname;
  return url;
}

export function proxy(request: NextRequest) {
  const adminHost = getAdminHost();
  const docsHost = getDocsHost();
  if (!adminHost && !docsHost) {
    return NextResponse.next();
  }

  const requestHost =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host;
  const bareRequestHost = stripPort(requestHost);
  const bareAdminHost = stripPort(adminHost);
  const bareDocsHost = stripPort(docsHost);
  const mainHost = getMainHost();
  const { pathname } = request.nextUrl;

  // 1) Requests hitting the dedicated admin subdomain (e.g. admin.mydomain.com)
  if (bareAdminHost && bareRequestHost === bareAdminHost) {
    // Serve /admin cleanly at "/"
    if (pathname === "/") {
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = "/admin";
      return NextResponse.rewrite(rewriteUrl);
    }

    // Redirect /admin -> / so the URL stays clean on the admin subdomain
    if (pathname === "/admin") {
      const cleanUrl = request.nextUrl.clone();
      cleanUrl.pathname = "/";
      return NextResponse.redirect(cleanUrl);
    }

    if (matchesPrefix(pathname, ADMIN_ALLOWED_PREFIXES)) {
      return NextResponse.next();
    }

    // Redirect /docs on admin subdomain to docs subdomain if configured
    if (docsHost && (pathname === "/docs" || pathname.startsWith("/docs/"))) {
      const subPath = pathname.replace(/^\/docs/, "") || "/";
      return NextResponse.redirect(buildTargetUrl(request, docsHost, subPath));
    }

    // Non-admin app routes (e.g. /console, /browse, /pods) redirect to main domain
    if (mainHost && stripPort(mainHost) !== bareAdminHost && !pathname.startsWith("/api/")) {
      return NextResponse.redirect(buildTargetUrl(request, mainHost, pathname));
    }

    return NextResponse.next();
  }

  // 2) Requests hitting the dedicated docs subdomain (e.g. docs.mydomain.com)
  if (bareDocsHost && bareRequestHost === bareDocsHost) {
    // Allow Fumadocs search & llms.txt directly on docs subdomain
    if (matchesPrefix(pathname, DOCS_PASSTHROUGH_PREFIXES)) {
      return NextResponse.next();
    }

    // Redirect /admin to admin subdomain (or main host)
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      if (adminHost) {
        const subPath = pathname.replace(/^\/admin/, "") || "/";
        return NextResponse.redirect(buildTargetUrl(request, adminHost, subPath));
      }
      if (mainHost && stripPort(mainHost) !== bareDocsHost) {
        return NextResponse.redirect(buildTargetUrl(request, mainHost, pathname));
      }
    }

    // Redirect main-app routes (e.g. /console, /browse, /api-keys) to main domain
    if (
      mainHost &&
      stripPort(mainHost) !== bareDocsHost &&
      matchesPrefix(pathname, MAIN_APP_PREFIXES)
    ) {
      return NextResponse.redirect(buildTargetUrl(request, mainHost, pathname));
    }

    // Strip redundant /docs prefix on docs subdomain (e.g. /docs/quickstart -> /quickstart)
    if (pathname === "/docs" || pathname.startsWith("/docs/")) {
      const cleanUrl = request.nextUrl.clone();
      cleanUrl.pathname = pathname.replace(/^\/docs/, "") || "/";
      return NextResponse.redirect(cleanUrl);
    }

    // Skip other API routes
    if (pathname.startsWith("/api/")) {
      return NextResponse.next();
    }

    // Rewrite "/" -> "/docs" and "/<slug>" -> "/docs/<slug>"
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = pathname === "/" ? "/docs" : `/docs${pathname}`;
    return NextResponse.rewrite(rewriteUrl);
  }

  // 3) Requests hitting the main domain: redirect /admin and /docs to their subdomains
  if (adminHost && (pathname === "/admin" || pathname.startsWith("/admin/"))) {
    const subPath = pathname.replace(/^\/admin/, "") || "/";
    return NextResponse.redirect(buildTargetUrl(request, adminHost, subPath));
  }

  if (docsHost && (pathname === "/docs" || pathname.startsWith("/docs/"))) {
    const subPath = pathname.replace(/^\/docs/, "") || "/";
    return NextResponse.redirect(buildTargetUrl(request, docsHost, subPath));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|images/|favicon.ico|icon.svg|logo.svg|robots.txt|sitemap.xml).*)",
  ],
};
