import { randomUUID } from "crypto";
import { Databases, ID, Query } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  OperatorSettingsDoc,
  UserProfileDoc,
} from "./appwrite/config";

export const DEFAULT_MAX_CONCURRENT_PODS = 2;
export const DEFAULT_ADMIN_MAX_CONCURRENT_PODS = 10;
export const MIN_POD_QUOTA = 0;
export const MAX_POD_QUOTA = 100;
export const QUOTA_SETTINGS_DOC_ID = "quota_config";
export const PENDING_POD_ID_PREFIX = "pending:";
export const PENDING_RESERVATION_TTL_MS = 2 * 60 * 1000;

export function isPendingPodReservation(
  liumPodId: string | null | undefined
): boolean {
  return typeof liumPodId === "string" && liumPodId.startsWith(PENDING_POD_ID_PREFIX);
}

/**
 * Null/undefined-safe resolver for a user's concurrent pod limit.
 * Prevents silent quota bypass when `max_concurrent_pods` is missing on a profile document.
 */
export function resolveMaxConcurrentPods(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(MIN_POD_QUOTA, Math.floor(value));
  }
  return DEFAULT_MAX_CONCURRENT_PODS;
}

export class PodQuotaExceededError extends Error {
  readonly maxConcurrentPods: number;
  readonly activePodCount: number;

  constructor(maxConcurrentPods: number, activePodCount: number) {
    super(
      `Concurrent pod limit reached (${maxConcurrentPods}). Terminate an existing pod or contact support to raise your quota.`
    );
    this.name = "PodQuotaExceededError";
    this.maxConcurrentPods = maxConcurrentPods;
    this.activePodCount = activePodCount;
  }
}

// Per-user in-process launch queue to serialize simultaneous launch requests on the same server instance.
const userLaunchLocks = new Map<string, Promise<unknown>>();

export async function withUserPodLaunchLock<T>(
  userId: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = userLaunchLocks.get(userId) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = prev.catch(() => undefined).then(() => current);
  userLaunchLocks.set(userId, chained);

  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (userLaunchLocks.get(userId) === chained) {
      userLaunchLocks.delete(userId);
    }
  }
}

export async function countActivePodsForUser(
  databases: Databases,
  userId: string
): Promise<number> {
  const res = await databases.listDocuments(
    APPWRITE_CONFIG.databaseId,
    APPWRITE_CONFIG.collections.pods,
    [
      Query.equal("user_id", userId),
      Query.equal("status", ["starting", "running"]),
      Query.limit(1),
    ]
  );
  return res.total;
}

export interface PodSlotReservationInput {
  userId: string;
  maxConcurrentPods: unknown;
  executorId: string;
  podName: string;
  gpuModel: string;
  gpuCount: number;
  templateId: string;
  templateName: string;
  customImage: string | null;
  wholesaleRateHrMicroUsd: number;
  retailRateHrMicroUsd: number;
}

export interface PodSlotReservation {
  docId: string;
  pendingLiumPodId: string;
  maxConcurrentPods: number;
}

/**
 * Reserves a concurrent pod quota slot in Appwrite *before* calling upstream `rentPod()`.
 * Re-verifies the active count immediately after insert so even cross-instance races
 * cannot exceed `maxConcurrentPods`.
 */
export async function reservePodQuotaSlot(
  databases: Databases,
  input: PodSlotReservationInput
): Promise<PodSlotReservation> {
  const maxConcurrentPods = resolveMaxConcurrentPods(input.maxConcurrentPods);
  const currentActive = await countActivePodsForUser(databases, input.userId);
  if (currentActive >= maxConcurrentPods) {
    throw new PodQuotaExceededError(maxConcurrentPods, currentActive);
  }

  const nowIso = new Date().toISOString();
  const pendingLiumPodId = `${PENDING_POD_ID_PREFIX}${randomUUID()}`;
  const reserved = await databases.createDocument(
    APPWRITE_CONFIG.databaseId,
    APPWRITE_CONFIG.collections.pods,
    ID.unique(),
    {
      user_id: input.userId,
      lium_pod_id: pendingLiumPodId,
      executor_id: input.executorId,
      name: input.podName,
      gpu_model: input.gpuModel,
      gpu_count: input.gpuCount,
      template_id: input.templateId,
      template_name: input.templateName,
      custom_image: input.customImage,
      wholesale_rate_hr_micro_usd: input.wholesaleRateHrMicroUsd,
      retail_rate_hr_micro_usd: input.retailRateHrMicroUsd,
      status: "starting",
      ssh_command: null,
      jupyter_url: null,
      ports_json: null,
      started_at: nowIso,
      last_billed_at: nowIso,
      stopped_at: null,
      total_billed_micro_usd: 0,
      stop_reason: null,
    }
  );

  // Cross-instance race check: if another instance reserved at the exact same moment, roll back.
  const afterCount = await countActivePodsForUser(databases, input.userId);
  if (afterCount > maxConcurrentPods) {
    await releasePodQuotaSlot(databases, reserved.$id);
    throw new PodQuotaExceededError(maxConcurrentPods, afterCount - 1);
  }

  return {
    docId: reserved.$id,
    pendingLiumPodId,
    maxConcurrentPods,
  };
}

export async function releasePodQuotaSlot(
  databases: Databases,
  reservationDocId: string
): Promise<void> {
  try {
    await databases.deleteDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pods,
      reservationDocId
    );
  } catch (err) {
    console.warn(
      `[pod-quota] Failed to release reservation ${reservationDocId}:`,
      err
    );
  }
}

/**
 * Reads the global default concurrent pod cap for new users from `operator_settings`.
 * Falls back to `DEFAULT_MAX_CONCURRENT_PODS` (2) if not yet configured.
 */
export async function getGlobalDefaultPodQuota(
  databases: Databases
): Promise<number> {
  try {
    const doc = (await databases.getDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.operatorSettings,
      QUOTA_SETTINGS_DOC_ID
    )) as unknown as OperatorSettingsDoc;
    return resolveMaxConcurrentPods(doc.default_max_concurrent_pods);
  } catch {
    return DEFAULT_MAX_CONCURRENT_PODS;
  }
}

async function ensureDefaultQuotaAttribute(databases: Databases): Promise<void> {
  try {
    await databases.createIntegerAttribute(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.operatorSettings,
      "default_max_concurrent_pods",
      false,
      MIN_POD_QUOTA,
      MAX_POD_QUOTA,
      DEFAULT_MAX_CONCURRENT_PODS
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (!msg.includes("already exists") && !msg.includes("409")) {
      throw err;
    }
  }
  // Brief wait for Appwrite to finish indexing the newly added attribute
  await new Promise((r) => setTimeout(r, 1500));
}

async function upsertQuotaSettingsDoc(
  databases: Databases,
  value: number
): Promise<void> {
  const payload = {
    key: QUOTA_SETTINGS_DOC_ID,
    default_max_concurrent_pods: value,
  };
  try {
    await databases.updateDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.operatorSettings,
      QUOTA_SETTINGS_DOC_ID,
      payload
    );
  } catch (updateErr) {
    const msg = updateErr instanceof Error ? updateErr.message.toLowerCase() : "";
    if (msg.includes("unknown attribute") || msg.includes("default_max_concurrent_pods")) {
      throw updateErr;
    }
    await databases.createDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.operatorSettings,
      QUOTA_SETTINGS_DOC_ID,
      payload
    );
  }
}

/**
 * Persists the global default concurrent pod cap in `operator_settings`.
 * Automatically provisions the `default_max_concurrent_pods` attribute if missing.
 */
export async function setGlobalDefaultPodQuota(
  databases: Databases,
  value: number
): Promise<number> {
  const clamped = Math.min(MAX_POD_QUOTA, Math.max(MIN_POD_QUOTA, Math.floor(value)));
  try {
    await upsertQuotaSettingsDoc(databases, clamped);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("unknown attribute") || msg.includes("default_max_concurrent_pods")) {
      await ensureDefaultQuotaAttribute(databases);
      await upsertQuotaSettingsDoc(databases, clamped);
    } else {
      throw err;
    }
  }
  return clamped;
}

/**
 * Bulk-updates `max_concurrent_pods` across existing user profiles.
 * By default only updates standard `"user"` accounts; set `includeAdmins: true` to update admins too.
 */
export async function applyGlobalQuotaToExistingUsers(
  databases: Databases,
  value: number,
  options?: { includeAdmins?: boolean }
): Promise<number> {
  const clamped = Math.min(MAX_POD_QUOTA, Math.max(MIN_POD_QUOTA, Math.floor(value)));
  const includeAdmins = Boolean(options?.includeAdmins);
  let updatedCount = 0;
  let cursorAfter: string | undefined;

  while (true) {
    const queries = [Query.limit(100)];
    if (!includeAdmins) {
      queries.push(Query.equal("role", "user"));
    }
    if (cursorAfter) {
      queries.push(Query.cursorAfter(cursorAfter));
    }

    const res = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.userProfiles,
      queries
    );
    const docs = res.documents as unknown as UserProfileDoc[];
    if (docs.length === 0) break;

    await Promise.all(
      docs.map(async (profile) => {
        if (profile.max_concurrent_pods === clamped) return;
        await databases.updateDocument(
          APPWRITE_CONFIG.databaseId,
          APPWRITE_CONFIG.collections.userProfiles,
          profile.$id,
          { max_concurrent_pods: clamped }
        );
        updatedCount++;
      })
    );

    if (docs.length < 100) break;
    cursorAfter = docs[docs.length - 1].$id;
  }

  return updatedCount;
}
