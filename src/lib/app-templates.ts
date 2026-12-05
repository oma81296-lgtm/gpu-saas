import crypto from "crypto";

/**
 * Checks whether a Docker image name (without or with tag/registry) is ostris/aitoolkit.
 */
export function isAiToolkitImage(image: string | null | undefined): boolean {
  if (!image) return false;
  const normalized = image.trim().toLowerCase().split(":")[0];
  return (
    normalized === "ostris/aitoolkit" ||
    normalized.endsWith("/ostris/aitoolkit")
  );
}

/**
 * Builds the container environment for a temporary template.
 * For ostris/aitoolkit, automatically injects NODE_ENV=production, TZ=UTC,
 * and a per-pod random AI_TOOLKIT_AUTH password (unless the caller already provided one).
 */
export function prepareTemplateEnvironment(
  dockerImage: string,
  userEnvVars?: Record<string, string>
): {
  environment: Record<string, string>;
  appAuthToken: string | null;
} {
  const env: Record<string, string> = { ...(userEnvVars || {}) };

  if (isAiToolkitImage(dockerImage)) {
    if (!env.NODE_ENV) env.NODE_ENV = "production";
    if (!env.TZ) env.TZ = "UTC";
    if (!env.AI_TOOLKIT_AUTH || !env.AI_TOOLKIT_AUTH.trim()) {
      env.AI_TOOLKIT_AUTH = crypto.randomBytes(18).toString("base64url");
    }
    return {
      environment: env,
      appAuthToken: env.AI_TOOLKIT_AUTH,
    };
  }

  return {
    environment: env,
    appAuthToken: null,
  };
}
