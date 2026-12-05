import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "./appwrite/server";
import { LiumApiError } from "./lium/client";

const UPSTREAM_ACCOUNT_OR_AUTH_RE =
  /insufficient\s+balance|no\s+balance|top\s*up|\/billing\b|api\s*key/i;

export function scrubUpstreamBranding(message: string): string {
  return message
    .replace(/https?:\/\/[^\s]*lium[^\s]*/gi, "")
    .replace(/\blium_api_key\b/gi, "compute provider credentials")
    .replace(/\blium(\.io)?\b/gi, "compute provider")
    .replace(/\bexecutors\b/gi, "GPU nodes")
    .replace(/\bexecutor\b/gi, "GPU node")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function sanitizeUpstreamMessage(err: LiumApiError): {
  status: number;
  message: string;
} {
  // Never expose master wholesale account balance, billing, or upstream auth/config errors to end users
  const rawMessage = err.message || "";
  const rawCode = err.code || "";
  if (
    err.status === 401 ||
    err.status === 402 ||
    err.status === 403 ||
    err.code === "lium_not_configured" ||
    UPSTREAM_ACCOUNT_OR_AUTH_RE.test(rawMessage) ||
    UPSTREAM_ACCOUNT_OR_AUTH_RE.test(rawCode)
  ) {
    return {
      status: 503,
      message:
        "GPU provisioning is temporarily unavailable. Please try again shortly or contact support.",
    };
  }
  if (err.status === 404) {
    return {
      status: 404,
      message: "The requested GPU resource could not be found.",
    };
  }
  if (err.status === 409) {
    return {
      status: 409,
      message:
        "This GPU node is no longer available or its price changed. Refresh the marketplace and try another node.",
    };
  }

  const cleaned = scrubUpstreamBranding(rawMessage);

  const status = err.status >= 400 && err.status < 600 ? err.status : 502;
  return {
    status,
    message:
      cleaned ||
      "Unable to complete the GPU request right now. Please try again.",
  };
}

export function getSafeErrorMessage(
  err: unknown,
  fallback = "Unable to complete the request right now. Please try again."
): string {
  if (err instanceof LiumApiError) {
    console.error("[upstream:error]", {
      status: err.status,
      code: err.code,
      message: err.message,
      hint: err.hint,
      requestId: err.requestId,
    });
    return sanitizeUpstreamMessage(err).message;
  }
  if (err instanceof Error && err.message) {
    const cleaned = scrubUpstreamBranding(err.message);
    return cleaned || fallback;
  }
  return fallback;
}

export function handleApiError(err: unknown) {
  if (err instanceof AuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof LiumApiError) {
    console.error("[upstream:error]", {
      status: err.status,
      code: err.code,
      message: err.message,
      hint: err.hint,
      requestId: err.requestId,
    });
    const sanitized = sanitizeUpstreamMessage(err);
    return NextResponse.json(
      { error: sanitized.message },
      { status: sanitized.status }
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      { status: 400 }
    );
  }
  console.error("[api:error]", err);
  const message = getSafeErrorMessage(err, "Internal server error");
  return NextResponse.json({ error: message }, { status: 500 });
}
