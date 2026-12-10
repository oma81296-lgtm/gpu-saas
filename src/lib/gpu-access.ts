/**
 * Client-safe helpers for GPU models that require manual admin approval
 * before a user can deploy them.
 */
export const RESTRICTED_GPU_MODELS = [
  "GB300",
  "B300 SXM6 AC",
  "B200",
] as const;

const RESTRICTED_MODEL_MAP = new Map<string, string>(
  RESTRICTED_GPU_MODELS.map((m) => [normalizeGpuModelKey(m), m])
);

export function normalizeGpuModelKey(gpuModel: string): string {
  return gpuModel.trim().replace(/\s+/g, " ").toLowerCase();
}

export function isRestrictedGpuModel(gpuModel: string): boolean {
  return RESTRICTED_MODEL_MAP.has(normalizeGpuModelKey(gpuModel));
}

export function getCanonicalRestrictedGpuModel(gpuModel: string): string | null {
  return RESTRICTED_MODEL_MAP.get(normalizeGpuModelKey(gpuModel)) ?? null;
}
