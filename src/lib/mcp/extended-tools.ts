import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ID, Query } from "node-appwrite";
import { z } from "zod";
import {
  APPWRITE_CONFIG,
  BackupDoc,
  PodDoc,
  VolumeDoc,
} from "@/lib/appwrite/config";
import {
  AuthenticatedContext,
  createAdminAppwrite,
} from "@/lib/appwrite/server";
import { getSafeErrorMessage } from "@/lib/api-error";
import {
  BRAND,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  microUsdToUsd,
  usdToMicroUsd,
} from "@/lib/brand";
import { createPaymentCheckout } from "@/lib/payments";
import { decodeGpuId } from "@/lib/gpu-id";
import { resolveMaxConcurrentPods } from "@/lib/pod-quota";
import {
  createLiumVolume,
  fetchPublicNodes,
  getPodGpuUtilization,
  isLiumConfigured,
  listAllBackupLogs,
  listLiumVolumes,
  rebootLiumPod,
  resetLiumPodGpu,
  triggerPodBackup,
} from "@/lib/lium/client";
import {
  buildMarketplaceNodes,
  computeStorageMonthlyRateUsd,
  getActivePricingRules,
} from "@/lib/pricing";

function jsonText(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: message }],
  };
}

function normalizeBackupStatus(raw?: string): BackupDoc["status"] {
  const s = (raw || "").toLowerCase();
  if (s === "completed" || s === "success" || s === "done") return "completed";
  if (s === "in_progress" || s === "running" || s === "uploading")
    return "in_progress";
  if (s === "failed" || s === "error" || s === "cancelled") return "failed";
  if (s === "deleted") return "deleted";
  return "pending";
}

async function loadOwnedPod(
  ctx: AuthenticatedContext,
  podId: string
): Promise<PodDoc | null> {
  const { databases } = createAdminAppwrite();
  const pod = (await databases.getDocument(
    APPWRITE_CONFIG.databaseId,
    APPWRITE_CONFIG.collections.pods,
    podId
  )) as unknown as PodDoc;
  if (pod.user_id !== ctx.userId) return null;
  return pod;
}

export function registerExtendedMcpTools(
  server: McpServer,
  ctx: AuthenticatedContext
) {
  // 9. get_gpu_prices
  server.tool(
    "get_gpu_prices",
    `Get an aggregated live pricing summary (min, average, max $/hr per GPU and available node counts) grouped by GPU model on ${BRAND.name}.`,
    {
      gpu_model: z
        .string()
        .optional()
        .describe("Optional filter substring, e.g. 'H100', '4090', 'A100', '6000'"),
    },
    async (args) => {
      try {
        const [feed, rules] = await Promise.all([
          fetchPublicNodes(),
          getActivePricingRules(),
        ]);
        let nodes = buildMarketplaceNodes(feed.nodes || [], rules);
        if (args.gpu_model) {
          const q = args.gpu_model.toLowerCase();
          nodes = nodes.filter((n) => n.gpuModel.toLowerCase().includes(q));
        }

        const grouped = new Map<
          string,
          {
            gpuModel: string;
            vramPerGpuGb: number;
            nodeCount: number;
            totalAvailableGpus: number;
            prices: number[];
          }
        >();

        for (const n of nodes) {
          const existing = grouped.get(n.gpuModel);
          if (existing) {
            existing.nodeCount += 1;
            existing.totalAvailableGpus += n.availableGpuCount;
            existing.prices.push(n.retailPricePerGpuHr);
          } else {
            grouped.set(n.gpuModel, {
              gpuModel: n.gpuModel,
              vramPerGpuGb: n.vramPerGpuGb,
              nodeCount: 1,
              totalAvailableGpus: n.availableGpuCount,
              prices: [n.retailPricePerGpuHr],
            });
          }
        }

        const summary = Array.from(grouped.values())
          .map((g) => {
            const min = Math.min(...g.prices);
            const max = Math.max(...g.prices);
            const avg = g.prices.reduce((a, b) => a + b, 0) / g.prices.length;
            return {
              gpuModel: g.gpuModel,
              vramPerGpuGb: g.vramPerGpuGb,
              availableNodes: g.nodeCount,
              totalAvailableGpus: g.totalAvailableGpus,
              minPricePerGpuHrUsd: Number(min.toFixed(2)),
              avgPricePerGpuHrUsd: Number(avg.toFixed(2)),
              maxPricePerGpuHrUsd: Number(max.toFixed(2)),
            };
          })
          .sort((a, b) => a.minPricePerGpuHrUsd - b.minPricePerGpuHrUsd);

        return jsonText({
          totalModels: summary.length,
          totalNodes: nodes.length,
          models: summary,
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to fetch GPU prices")
        );
      }
    }
  );

  // 10. quote_rent
  server.tool(
    "quote_rent",
    `Preview the exact hourly cost, 30-minute launch buffer requirement, estimated credit runway, and quota availability before calling deploy_pod.`,
    {
      gpu_id: z.string().min(1).describe("The opaque gpuId returned by list_gpus"),
      gpu_count: z
        .number()
        .int()
        .min(1)
        .max(16)
        .optional()
        .describe("Optional GPU count to quote"),
    },
    async (args) => {
      try {
        const resolvedExecutorId = decodeGpuId(args.gpu_id);
        if (!resolvedExecutorId) {
          return errorResult(
            "Invalid gpu_id. Call list_gpus first to get a valid gpuId."
          );
        }

        const { databases } = createAdminAppwrite();
        const [feed, rules, activeRes] = await Promise.all([
          fetchPublicNodes(),
          getActivePricingRules(),
          databases.listDocuments(
            APPWRITE_CONFIG.databaseId,
            APPWRITE_CONFIG.collections.pods,
            [
              Query.equal("user_id", ctx.userId),
              Query.equal("status", ["starting", "running"]),
              Query.limit(50),
            ]
          ),
        ]);

        const secureNodes = buildMarketplaceNodes(feed.nodes || [], rules);
        const node = secureNodes.find((n) => n.id === resolvedExecutorId);
        if (!node) {
          return errorResult(
            "Selected GPU node is no longer available. Call list_gpus again."
          );
        }

        const gpuCount = args.gpu_count || node.availableGpuCount;
        if (gpuCount < node.minRentableGpuCount || gpuCount > node.availableGpuCount) {
          return errorResult(
            node.minRentableGpuCount === node.availableGpuCount
              ? `This node is only available as a full-host rental (${node.availableGpuCount}x ${node.gpuModel}).`
              : `gpu_count must be between ${node.minRentableGpuCount} and ${node.availableGpuCount} for this node.`
          );
        }
        const retailHrUsd = Number((node.retailPricePerGpuHr * gpuCount).toFixed(2));
        const retailHrMicro = usdToMicroUsd(retailHrUsd);
        const minBufferMicro = Math.ceil(retailHrMicro * 0.5);
        const balanceMicro = ctx.profile.balance_micro_usd;
        const balanceUsd = Number(microUsdToUsd(balanceMicro).toFixed(2));
        const minBufferUsd = Number(microUsdToUsd(minBufferMicro).toFixed(2));
        const maxConcurrentPods = resolveMaxConcurrentPods(
          ctx.profile.max_concurrent_pods
        );
        const canAfford = balanceMicro >= minBufferMicro;
        const quotaAvailable = activeRes.total < maxConcurrentPods;
        const estimatedRunwayHours =
          retailHrUsd > 0 ? Number((balanceUsd / retailHrUsd).toFixed(2)) : null;

        return jsonText({
          gpuModel: node.gpuModel,
          gpuCount,
          vramPerGpuGb: node.vramPerGpuGb,
          location: node.city ? `${node.city}, ${node.country}` : node.country,
          hourlyRateUsd: retailHrUsd,
          minLaunchBufferUsd: minBufferUsd,
          currentBalanceUsd: balanceUsd,
          canAfford,
          estimatedRunwayHours,
          activePodCount: activeRes.total,
          maxConcurrentPods,
          quotaAvailable,
          readyToDeploy: canAfford && quotaAvailable,
          ...(canAfford
            ? {}
            : {
                hint: "Insufficient credits. Call create_topup_link to generate a checkout URL for the user.",
              }),
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to quote GPU rental")
        );
      }
    }
  );

  // 11. prepare_stop
  server.tool(
    "prepare_stop",
    "Dry-run preview before stop_pod: shows elapsed unbilled time, pending final settlement cost, and total spend without terminating the pod.",
    {
      pod_id: z.string().min(1).describe("The podId to preview stopping"),
    },
    async (args) => {
      try {
        const pod = await loadOwnedPod(ctx, args.pod_id);
        if (!pod) return errorResult("Pod not found or access denied.");

        if (pod.status === "stopped" || pod.status === "fault_closed") {
          return jsonText({
            podId: pod.$id,
            podName: pod.name,
            alreadyStopped: true,
            totalBilledUsd: Number(
              microUsdToUsd(pod.total_billed_micro_usd).toFixed(4)
            ),
          });
        }

        const nowMs = Date.now();
        const lastBilledMs = new Date(pod.last_billed_at).getTime();
        const elapsedUnbilledSec = Math.max(
          0,
          Math.floor((nowMs - lastBilledMs) / 1000)
        );
        const pendingChargeMicro = Math.floor(
          (elapsedUnbilledSec * pod.retail_rate_hr_micro_usd) / 3600
        );
        const projectedTotalMicro = pod.total_billed_micro_usd + pendingChargeMicro;

        return jsonText({
          podId: pod.$id,
          podName: pod.name,
          status: pod.status,
          gpuModel: pod.gpu_model,
          gpuCount: pod.gpu_count,
          hourlyRateUsd: Number(
            microUsdToUsd(pod.retail_rate_hr_micro_usd).toFixed(2)
          ),
          elapsedUnbilledSeconds: elapsedUnbilledSec,
          estimatedFinalSettlementUsd: Number(
            microUsdToUsd(pendingChargeMicro).toFixed(4)
          ),
          projectedTotalBilledUsd: Number(
            microUsdToUsd(projectedTotalMicro).toFixed(4)
          ),
          nextStep: "Call stop_pod with this pod_id to confirm termination.",
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to preview pod stop")
        );
      }
    }
  );

  // 12. create_topup_link
  server.tool(
    "create_topup_link",
    `Generate a secure hosted checkout link to top up prepaid ${BRAND.name} GPU credits ($${TOPUP_MIN_USD} to $${TOPUP_MAX_USD}, whole USD amounts).`,
    {
      amount_usd: z
        .number()
        .int()
        .min(TOPUP_MIN_USD)
        .max(TOPUP_MAX_USD)
        .describe(
          `Whole USD amount to top up ($${TOPUP_MIN_USD} to $${TOPUP_MAX_USD}, e.g. 25 for $25)`
        ),
    },
    async (args) => {
      try {
        const session = await createPaymentCheckout({
          amountUsd: args.amount_usd,
          userId: ctx.userId,
          email: ctx.email,
        });
        return jsonText({
          provider: session.provider,
          amountUsd: session.amountUsd,
          checkoutUrl: session.checkoutUrl,
          note: "Present checkoutUrl to the user so they can complete payment in their browser. Credits are added automatically after checkout.",
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to create top-up link")
        );
      }
    }
  );

  // 13. reboot_pod
  server.tool(
    "reboot_pod",
    "Reboot a running GPU pod without terminating it or losing its IP/configuration. Optionally attach an active persistent volume (only if the pod has no volume yet).",
    {
      pod_id: z.string().min(1).describe("The podId to reboot"),
      volume_id: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Optional persistent volumeId from list_volumes / create_volume to attach during reboot (mounts at /mnt)"
        ),
    },
    async (args) => {
      try {
        const pod = await loadOwnedPod(ctx, args.pod_id);
        if (!pod) return errorResult("Pod not found or access denied.");
        if (pod.status !== "running" && pod.status !== "starting") {
          return errorResult(
            `Cannot reboot pod '${pod.name}' because its status is '${pod.status}'.`
          );
        }
        let liumVolumeId: string | undefined;
        if (args.volume_id) {
          const { databases } = createAdminAppwrite();
          const vol = (await databases.getDocument(
            APPWRITE_CONFIG.databaseId,
            APPWRITE_CONFIG.collections.volumes,
            args.volume_id
          )) as unknown as VolumeDoc;
          if (
            (vol.user_id !== ctx.userId && ctx.profile.role !== "admin") ||
            vol.status !== "active"
          ) {
            return errorResult(
              "Selected persistent volume is invalid or unavailable."
            );
          }
          liumVolumeId = vol.lium_volume_id;
        }
        await rebootLiumPod(
          pod.lium_pod_id,
          liumVolumeId ? { volumeId: liumVolumeId } : undefined
        );
        return jsonText({
          rebooted: true,
          podId: pod.$id,
          podName: pod.name,
          attachedVolumeId: args.volume_id || null,
          note: "Reboot initiated. Wait 15-30 seconds before running exec_in_pod or connecting.",
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to reboot pod")
        );
      }
    }
  );

  // 14. reset_pod_gpu
  server.tool(
    "reset_pod_gpu",
    "Reset GPU(s) on a running pod to recover from CUDA hangs or out-of-memory states without re-deploying.",
    {
      pod_id: z.string().min(1).describe("The podId whose GPU(s) to reset"),
      gpu_indices: z
        .array(z.number().int().min(0).max(15))
        .optional()
        .describe("Optional list of GPU indices to reset (omit to reset all GPUs)"),
    },
    async (args) => {
      try {
        const pod = await loadOwnedPod(ctx, args.pod_id);
        if (!pod) return errorResult("Pod not found or access denied.");
        if (pod.status !== "running" && pod.status !== "starting") {
          return errorResult(
            `Cannot reset GPU on pod '${pod.name}' because its status is '${pod.status}'.`
          );
        }
        const result = await resetLiumPodGpu(pod.lium_pod_id, args.gpu_indices);
        return jsonText({
          podId: pod.$id,
          podName: pod.name,
          resetStatus: result,
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to reset pod GPU")
        );
      }
    }
  );

  // 15. get_pod_utilization
  server.tool(
    "get_pod_utilization",
    "Check live GPU utilization and VRAM telemetry for a running pod to see if a workload is active or idle.",
    {
      pod_id: z.string().min(1).describe("The podId to inspect"),
    },
    async (args) => {
      try {
        const pod = await loadOwnedPod(ctx, args.pod_id);
        if (!pod) return errorResult("Pod not found or access denied.");
        if (pod.status !== "running" && pod.status !== "starting") {
          return errorResult(
            `Pod '${pod.name}' is '${pod.status}'; live GPU utilization is only available for running pods.`
          );
        }
        const utilization = await getPodGpuUtilization(pod.lium_pod_id);
        return jsonText({
          podId: pod.$id,
          podName: pod.name,
          gpuModel: pod.gpu_model,
          gpuCount: pod.gpu_count,
          utilization,
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to fetch GPU utilization")
        );
      }
    }
  );

  // 16. list_volumes
  server.tool(
    "list_volumes",
    "List the user's active persistent storage volumes (which can be attached to pods via deploy_pod volume_id to keep model weights & datasets across restarts).",
    {},
    async () => {
      try {
        const { databases } = createAdminAppwrite();
        const { databaseId, collections } = APPWRITE_CONFIG;
        const [volRes, rules] = await Promise.all([
          databases.listDocuments(databaseId, collections.volumes, [
            Query.equal("user_id", ctx.userId),
            Query.equal("status", "active"),
            Query.orderDesc("$createdAt"),
            Query.limit(50),
          ]),
          getActivePricingRules(),
        ]);

        const retailPerGbMonthUsd = computeStorageMonthlyRateUsd(rules);
        const volumes = volRes.documents as unknown as VolumeDoc[];
        const attachedMap = new Map<string, string>();

        if (volumes.length > 0 && isLiumConfigured()) {
          try {
            const live = await listLiumVolumes();
            const liveMap = new Map(live.map((v) => [v.id, v]));
            await Promise.all(
              volumes.map(async (vol) => {
                const lv = liveMap.get(vol.lium_volume_id);
                if (!lv) return;
                if (lv.pod?.pod_name) attachedMap.set(vol.$id, lv.pod.pod_name);
                const sizeGb = Number((lv.current_size_gb ?? 0).toFixed(3));
                if (Math.abs(sizeGb - vol.current_size_gb) > 0.001) {
                  await databases.updateDocument(
                    databaseId,
                    collections.volumes,
                    vol.$id,
                    { current_size_gb: sizeGb }
                  );
                  vol.current_size_gb = sizeGb;
                }
              })
            );
          } catch {
            // Non-fatal sync error
          }
        }

        return jsonText({
          retailPerGbMonthUsd,
          count: volumes.length,
          volumes: volumes.map((v) => ({
            volumeId: v.$id,
            name: v.name,
            description: v.description || null,
            currentSizeGb: v.current_size_gb,
            attachedPodName: attachedMap.get(v.$id) || null,
            createdAt: v.$createdAt,
          })),
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to list volumes")
        );
      }
    }
  );

  // 17. create_volume
  server.tool(
    "create_volume",
    "Create a new persistent storage volume that survives pod termination and can be attached in deploy_pod via volume_id.",
    {
      name: z
        .string()
        .trim()
        .min(2)
        .max(64)
        .regex(
          /^[a-zA-Z0-9._-]+$/,
          "Use letters, numbers, dots, underscores, or hyphens"
        )
        .describe("Volume name, e.g. 'models-cache'"),
      description: z.string().trim().max(300).optional(),
    },
    async (args) => {
      try {
        if (ctx.profile.balance_micro_usd <= 0) {
          return errorResult(
            "A positive credit balance is required before creating persistent volumes. Use create_topup_link to add credits."
          );
        }

        const { databases } = createAdminAppwrite();
        if (ctx.profile.role !== "admin") {
          const topupsRes = await databases.listDocuments(
            APPWRITE_CONFIG.databaseId,
            APPWRITE_CONFIG.collections.creditLedger,
            [
              Query.equal("user_id", ctx.userId),
              Query.equal("type", "topup"),
              Query.limit(1),
            ]
          );
          if (topupsRes.documents.length === 0) {
            return errorResult(
              "Creating a persistent volume requires at least one completed credit top-up (promotional or admin credits alone do not qualify). Use create_topup_link to add credits."
            );
          }
        }

        const liumVol = await createLiumVolume({
          name: `${ctx.userId.slice(0, 8)}-${args.name}`,
          description: args.description || `VoltGPU volume for ${ctx.userId}`,
        });

        const saved = (await databases.createDocument(
          APPWRITE_CONFIG.databaseId,
          APPWRITE_CONFIG.collections.volumes,
          ID.unique(),
          {
            user_id: ctx.userId,
            lium_volume_id: liumVol.id,
            name: args.name,
            description: args.description || null,
            current_size_gb: liumVol.current_size_gb ?? 0,
            total_billed_micro_usd: 0,
            status: "active",
            last_billed_date: null,
          }
        )) as unknown as VolumeDoc;

        return jsonText({
          volume: {
            volumeId: saved.$id,
            name: saved.name,
            description: saved.description || null,
            currentSizeGb: saved.current_size_gb,
          },
          nextStep:
            "Pass this volumeId as volume_id in deploy_pod to mount it on a new GPU pod.",
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to create volume")
        );
      }
    }
  );

  // 18. list_backups
  server.tool(
    "list_backups",
    "List the user's pod backup snapshots (completed backups can be restored onto a new pod via deploy_pod backup_id).",
    {},
    async () => {
      try {
        const { databases } = createAdminAppwrite();
        const { databaseId, collections } = APPWRITE_CONFIG;

        const [backupsRes, podsRes] = await Promise.all([
          databases.listDocuments(databaseId, collections.backups, [
            Query.equal("user_id", ctx.userId),
            Query.notEqual("status", "deleted"),
            Query.orderDesc("$createdAt"),
            Query.limit(50),
          ]),
          databases.listDocuments(databaseId, collections.pods, [
            Query.equal("user_id", ctx.userId),
            Query.limit(100),
          ]),
        ]);

        const backups = backupsRes.documents as unknown as BackupDoc[];
        const userPods = podsRes.documents as unknown as PodDoc[];
        const userPodByLiumId = new Map(userPods.map((p) => [p.lium_pod_id, p]));
        const existingByLiumBackupId = new Map(
          backups.map((b) => [b.lium_backup_log_id, b])
        );

        if (isLiumConfigured() && userPods.length > 0) {
          try {
            const liveLogs = await listAllBackupLogs();
            for (const log of liveLogs) {
              if (!log.id || !log.pod_id) continue;
              if (!userPodByLiumId.has(log.pod_id)) continue;
              let existing = existingByLiumBackupId.get(log.id);
              if (!existing) {
                existing = backups.find(
                  (b) =>
                    b.lium_backup_log_id.startsWith("pending-") &&
                    b.lium_pod_id === log.pod_id &&
                    (!log.name || b.name === log.name)
                );
              }
              if (!existing) continue;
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
            }
          } catch {
            // Non-fatal sync error
          }
        }

        return jsonText({
          count: backups.length,
          backups: backups.map((b) => ({
            backupId: b.$id,
            name: b.name,
            podName: b.pod_name,
            status: b.status,
            backupPath: b.backup_path,
            sizeMb: Number((b.size_bytes / (1024 * 1024)).toFixed(2)),
            createdAt: b.$createdAt,
          })),
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to list backups")
        );
      }
    }
  );

  // 19. create_backup
  server.tool(
    "create_backup",
    "Trigger an immediate backup snapshot of a running pod's files (great before calling stop_pod).",
    {
      pod_id: z.string().min(1).describe("The podId to snapshot"),
      name: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe("Optional snapshot name"),
      description: z.string().trim().max(300).optional(),
    },
    async (args) => {
      try {
        const pod = await loadOwnedPod(ctx, args.pod_id);
        if (!pod) return errorResult("Pod not found or access denied.");
        if (pod.status !== "running") {
          return errorResult(
            `Pod '${pod.name}' must be 'running' to trigger a backup (current status: '${pod.status}').`
          );
        }

        const backupName =
          args.name || `${pod.name}-${new Date().toISOString().slice(0, 16)}`;
        const log = await triggerPodBackup(pod.lium_pod_id, {
          name: backupName,
          description: args.description,
        });

        const { databases } = createAdminAppwrite();
        const saved = (await databases.createDocument(
          APPWRITE_CONFIG.databaseId,
          APPWRITE_CONFIG.collections.backups,
          ID.unique(),
          {
            user_id: ctx.userId,
            pod_id: pod.$id,
            lium_pod_id: pod.lium_pod_id,
            pod_name: pod.name,
            lium_backup_log_id: log.id || `pending-${Date.now()}`,
            name: backupName,
            description: args.description || null,
            backup_path: log.backup_path || "/root",
            size_bytes: Number(log.size_bytes ?? 0),
            status: "in_progress",
          }
        )) as unknown as BackupDoc;

        return jsonText({
          backup: {
            backupId: saved.$id,
            name: saved.name,
            podName: saved.pod_name,
            status: saved.status,
            backupPath: saved.backup_path,
          },
          note: "Backup started. Call list_backups to monitor until status becomes 'completed' before stopping the pod.",
        });
      } catch (err) {
        return errorResult(
          getSafeErrorMessage(err, "Failed to create backup")
        );
      }
    }
  );
}
