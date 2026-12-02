import { NextRequest, NextResponse } from "next/server";
import { ID, Query } from "node-appwrite";
import { APPWRITE_CONFIG, BackupDoc, PodDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { isLiumConfigured, listAllBackupLogs } from "@/lib/lium/client";
import {
  computeStorageMonthlyRateUsd,
  getActivePricingRules,
} from "@/lib/pricing";
import { toPublicBackup } from "@/lib/public-docs";

function normalizeBackupStatus(raw?: string): BackupDoc["status"] {
  const s = (raw || "").toLowerCase();
  if (s === "completed" || s === "success" || s === "done") return "completed";
  if (s === "in_progress" || s === "running" || s === "uploading")
    return "in_progress";
  if (s === "failed" || s === "error" || s === "cancelled") return "failed";
  if (s === "deleted") return "deleted";
  return "pending";
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const [backupsRes, podsRes, rules] = await Promise.all([
      databases.listDocuments(databaseId, collections.backups, [
        Query.equal("user_id", ctx.userId),
        Query.notEqual("status", "deleted"),
        Query.orderDesc("$createdAt"),
        Query.limit(100),
      ]),
      databases.listDocuments(databaseId, collections.pods, [
        Query.equal("user_id", ctx.userId),
        Query.limit(200),
      ]),
      getActivePricingRules(),
    ]);

    const retailPerGbMonthUsd = computeStorageMonthlyRateUsd(rules);

    const backups = backupsRes.documents as unknown as BackupDoc[];
    const userPods = podsRes.documents as unknown as PodDoc[];
    const userPodByLiumId = new Map(userPods.map((p) => [p.lium_pod_id, p]));
    const existingByLiumBackupId = new Map(
      backups.map((b) => [b.lium_backup_log_id, b])
    );

    // Sync live status & sizes from Lium and import any scheduled backups for user's pods
    if (isLiumConfigured() && userPods.length > 0) {
      try {
        const liveLogs = await listAllBackupLogs();
        for (const log of liveLogs) {
          if (!log.id || !log.pod_id) continue;
          const ownedPod = userPodByLiumId.get(log.pod_id);
          if (!ownedPod) continue;

          const nextStatus = normalizeBackupStatus(log.status);
          const nextSize = Math.max(
            0,
            Math.trunc(
              Number(
                log.size_bytes ??
                  log.file_size_bytes ??
                  log.s3_content_length ??
                  log.total_bytes ??
                  log.processed_bytes ??
                  0
              )
            )
          );

          let existing = existingByLiumBackupId.get(log.id);
          if (!existing) {
            // Reconcile any placeholder pending-* row created when POST /backup didn't return an id
            existing = backups.find(
              (b) =>
                b.lium_backup_log_id.startsWith("pending-") &&
                b.lium_pod_id === log.pod_id &&
                (!log.name || b.name === log.name)
            );
          }
          if (existing) {
            const needsIdBackfill = existing.lium_backup_log_id !== log.id;
            if (
              needsIdBackfill ||
              existing.status !== nextStatus ||
              existing.size_bytes !== nextSize
            ) {
              const patch: Record<string, unknown> = {
                status: nextStatus,
                size_bytes: nextSize,
              };
              if (needsIdBackfill) {
                patch.lium_backup_log_id = log.id;
              }
              await databases.updateDocument(
                databaseId,
                collections.backups,
                existing.$id,
                patch
              );
              existing.lium_backup_log_id = log.id;
              existing.status = nextStatus;
              existing.size_bytes = nextSize;
              existingByLiumBackupId.set(log.id, existing);
            }
          } else if (nextStatus !== "deleted") {
            const created = (await databases.createDocument(
              databaseId,
              collections.backups,
              ID.unique(),
              {
                user_id: ctx.userId,
                pod_id: ownedPod.$id,
                lium_pod_id: ownedPod.lium_pod_id,
                pod_name: ownedPod.name,
                lium_backup_log_id: log.id,
                name: log.name || `Auto backup (${ownedPod.name})`,
                description: log.description || null,
                backup_path: log.backup_path || "/root",
                size_bytes: nextSize,
                status: nextStatus,
              }
            )) as unknown as BackupDoc;
            backups.unshift(created);
            existingByLiumBackupId.set(log.id, created);
          }
        }
      } catch (syncErr) {
        console.warn("[backups:sync]", syncErr);
      }
    }

    return NextResponse.json({
      retailPerGbMonthUsd,
      backups: backups.map(toPublicBackup),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
