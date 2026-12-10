/**
 * Feature flags for VoltGPU.
 *
 * Arbitrary user-supplied custom Docker image deployments are disabled by default
 * (curated-template-only mode for payment processor / MoR compliance).
 *
 * To re-enable later, set `NEXT_PUBLIC_ENABLE_CUSTOM_DOCKER=true` in your environment.
 */
export const CUSTOM_DOCKER_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_CUSTOM_DOCKER === "true";

/**
 * Server-side check for custom Docker image deployments.
 * Accepts either `NEXT_PUBLIC_ENABLE_CUSTOM_DOCKER=true` or `ENABLE_CUSTOM_DOCKER=true`.
 */
export function isCustomDockerEnabled(): boolean {
  return (
    process.env.NEXT_PUBLIC_ENABLE_CUSTOM_DOCKER === "true" ||
    process.env.ENABLE_CUSTOM_DOCKER === "true"
  );
}
