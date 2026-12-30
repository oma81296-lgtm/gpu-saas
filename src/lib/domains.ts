/**
 * Subdomain routing helpers for serving the Admin Panel on a dedicated host
 * (e.g. admin.voltgpu.cloud) while keeping a single Next.js deployment.
 */

function normalizeHost(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

export function stripPort(host: string): string {
  return normalizeHost(host).split(":")[0] || "";
}

export function getAdminHost(): string {
  return normalizeHost(process.env.NEXT_PUBLIC_ADMIN_HOST);
}

export function getDocsHost(): string {
  return normalizeHost(process.env.NEXT_PUBLIC_DOCS_HOST);
}

export function getMainHost(): string {
  const explicit = normalizeHost(process.env.NEXT_PUBLIC_MAIN_HOST);
  if (explicit) return explicit;
  return normalizeHost(process.env.NEXT_PUBLIC_APP_URL);
}

export function isLocalHost(host: string): boolean {
  const bare = stripPort(host);
  return (
    bare === "localhost" ||
    bare.endsWith(".localhost") ||
    bare === "127.0.0.1"
  );
}

export function isAdminHostname(host?: string | null): boolean {
  const adminHost = stripPort(getAdminHost());
  if (!adminHost || !host) return false;
  return stripPort(host) === adminHost;
}

export function isDocsHostname(host?: string | null): boolean {
  const docsHost = stripPort(getDocsHost());
  if (!docsHost || !host) return false;
  return stripPort(host) === docsHost;
}

/**
 * Returns the full URL to the Docs subdomain when NEXT_PUBLIC_DOCS_HOST is set,
 * or falls back to the local "/docs" path when subdomain routing is disabled.
 */
export function getDocsHref(path = "/"): {
  href: string;
  external: boolean;
} {
  const docsHost = getDocsHost();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  if (!docsHost) {
    return {
      href: normalizedPath === "/" ? "/docs" : `/docs${normalizedPath}`,
      external: false,
    };
  }

  const protocol = isLocalHost(docsHost) ? "http:" : "https:";
  return {
    href: `${protocol}//${docsHost}${normalizedPath}`,
    external: true,
  };
}

/**
 * Returns the full URL to the Admin Portal when NEXT_PUBLIC_ADMIN_HOST is set,
 * or falls back to the local "/admin" path when subdomain routing is disabled.
 */
export function getAdminPortalHref(path = "/"): {
  href: string;
  external: boolean;
} {
  const adminHost = getAdminHost();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  if (!adminHost) {
    return {
      href: normalizedPath === "/" ? "/admin" : `/admin${normalizedPath}`,
      external: false,
    };
  }

  const protocol = isLocalHost(adminHost) ? "http:" : "https:";
  return {
    href: `${protocol}//${adminHost}${normalizedPath}`,
    external: true,
  };
}

/**
 * Returns the full URL to the main user app when NEXT_PUBLIC_MAIN_HOST (or
 * NEXT_PUBLIC_APP_URL) is set and we're on a separate admin subdomain.
 */
export function getMainAppHref(path = "/console"): {
  href: string;
  external: boolean;
} {
  const adminHost = getAdminHost();
  const docsHost = getDocsHost();
  const mainHost = getMainHost();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  if ((!adminHost && !docsHost) || !mainHost) {
    return { href: normalizedPath, external: false };
  }

  const protocol = isLocalHost(mainHost) ? "http:" : "https:";
  return {
    href: `${protocol}//${mainHost}${normalizedPath}`,
    external: true,
  };
}

const MAIN_APP_PREFIXES = [
  "/console",
  "/browse",
  "/gpus",
  "/compare",
  "/apps",
  "/my-apps",
  "/marketplace",
  "/pods",
  "/volumes",
  "/backups",
  "/api-keys",
  "/ssh-keys",
  "/usage",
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

const MAIN_APP_EXACT_PATHS = new Set([
  "/billing",
  "/terms",
  "/refunds",
  "/privacy",
  "/aup",
]);

/**
 * Returns true if the given pathname belongs to the main app rather than the
 * docs portal (used by subdomain middleware and docs MDX link resolution).
 */
export function isMainAppPath(pathname: string): boolean {
  const cleanPath = pathname.split(/[?#]/)[0] || "/";
  if (MAIN_APP_EXACT_PATHS.has(cleanPath)) return true;
  return MAIN_APP_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}
