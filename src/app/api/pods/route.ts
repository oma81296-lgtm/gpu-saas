import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, BackupDoc, PodDoc, SshKeyDoc, VolumeDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { sendOperatorAlert } from "@/lib/alerts";
import { usdToMicroUsd } from "@/lib/brand";
import { decodeGpuId } from "@/lib/gpu-id";
import { isRestrictedGpuModel } from "@/lib/gpu-access";
import { hasApprovedGpuAccess } from "@/lib/gpu-access-server";
import {
  generateEphemeralSshPublicKey,
  getPlatformSshPublicKey,
  withPlatformSshKey,
} from "@/lib/pod-exec";
import {
  assertAllowedWorkload,
  assertNotSanctionedCountry,
} from "@/lib/compliance";
import {
  createTemporaryTemplate,
  fetchPublicNodes,
  isLiumConfigured,
  listLiumPods,
  rentPod,
} from "@/lib/lium/client";
import { isCustomDockerEnabled } from "@/lib/features";
import { getCuratedTemplates } from "@/lib/marketplace";
import { prepareTemplateEnvironment } from "@/lib/app-templates";
import { buildMarketplaceNodes, getActivePricingRules } from "@/lib/pricing";
import {
  countActivePodsForUser,
  isPendingPodReservation,
  PodQuotaExceededError,
  releasePodQuotaSlot,
  reservePodQuotaSlot,
  resolveMaxConcurrentPods,
  withUserPodLaunchLock,
} from "@/lib/pod-quota";
import { toPublicPod } from "@/lib/public-docs";

const launchPodSchema = z.object({
  executorId: z.string().min(1),
  podName: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Use letters, numbers, dots, underscores or hyphens"),
  gpuCount: z.number().int().min(1).max(16).optional(),
  sshKeyIds: z.array(z.string().min(1)).optional().default([]),
  enableJupyter: z.boolean().optional().default(true),
  volumeId: z.string().optional(),
  enableVolumeEncryption: z.boolean().optional().default(false),
  enableBackups: z.boolean().optional().default(false),
  backupId: z.string().optional(),
  restorePath: z
    .string()
    .trim()
    .optional()
    .refine(
      (p) => !p || p === "/root" || p.startsWith("/root/"),
      "Restore path must be /root or inside /root"
    ),
  // Either a curated template OR custom docker image
  templateId: z.string().optional(),
  templateSlug: z.string().optional(),
  templateName: z.string().optional(),
  customDockerImage: z.string().trim().optional(),
  customEnvVars: z.record(z.string(), z.string()).optional(),
  customPorts: z.array(z.number().int().min(1).max(65535)).optional(),
  startupCommands: z.string().max(2000).optional(),
});

function parseImageAndTag(fullImage: string): { image: string; tag: string } {
  const trimmed = fullImage.trim();
  const lastColon = trimmed.lastIndexOf(":");
  const lastSlash = trimmed.lastIndexOf("/");
  if (lastColon > lastSlash) {
    return {
      image: trimmed.slice(0, lastColon),
      tag: trimmed.slice(lastColon + 1) || "latest",
    };
  }
  return { image: trimmed, tag: "latest" };
}

function mapLiumStatus(status: string): PodDoc["status"] {
  const s = (status || "").toLowerCase();
  if (s === "running" || s === "active" || s === "ready") return "running";
  if (
    s === "starting" ||
    s === "creating" ||
    s === "pending" ||
    s === "pulling" ||
    s === "provisioning" ||
    s === "booting" ||
    s === "initializing" ||
    s === "scheduled"
  ) {
    return "starting";
  }
  if (s === "stopping" || s === "terminating") return "stopping";
  if (s === "failed" || s === "error") return "failed";
  if (
    s === "stopped" ||
    s === "terminated" ||
    s === "deleted" ||
    s === "completed" ||
    s === "cancelled" ||
    s === "expired"
  ) {
    return "stopped";
  }
  // Treat unrecognized intermediate statuses as starting rather than prematurely marking stopped
  return "starting";
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const { databases } = createAdminAppwrite();

    const res = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pods,
      [
        Query.equal("user_id", ctx.userId),
        Query.orderDesc("started_at"),
        Query.limit(50),
      ]
    );

    const pods = res.documents as unknown as PodDoc[];
    const activeLocal = pods.filter(
      (p) =>
        (p.status === "starting" || p.status === "running") &&
        !isPendingPodReservation(p.lium_pod_id)
    );

    // Opportunistically sync live connection details from Lium for active pods
    if (activeLocal.length > 0 && isLiumConfigured()) {
      try {
        const livePods = await listLiumPods();
        const liveMap = new Map(livePods.map((lp) => [lp.id, lp]));

        await Promise.all(
          activeLocal.map(async (pod) => {
            const live = liveMap.get(pod.lium_pod_id);
            if (!live) return;
            const nextStatus = mapLiumStatus(live.status);
            const nextSsh =
              live.ssh_connect_cmd || live.starting_ssh_connect_cmd || pod.ssh_command || null;
            const nextJupyter = live.jupyter_url || pod.jupyter_url || null;
            const nextPorts = live.ports_mapping
              ? JSON.stringify(live.ports_mapping)
              : pod.ports_json || null;

            if (
              nextStatus !== pod.status ||
              nextSsh !== pod.ssh_command ||
              nextJupyter !== pod.jupyter_url ||
              nextPorts !== pod.ports_json
            ) {
              await databases.updateDocument(
                APPWRITE_CONFIG.databaseId,
                APPWRITE_CONFIG.collections.pods,
                pod.$id,
                {
                  status: nextStatus,
                  ssh_command: nextSsh,
                  jupyter_url: nextJupyter,
                  ports_json: nextPorts,
                }
              );
              pod.status = nextStatus;
              pod.ssh_command = nextSsh;
              pod.jupyter_url = nextJupyter;
              pod.ports_json = nextPorts;
            }
          })
        );
      } catch (syncErr) {
        console.warn("[pods:sync] skipped live sync:", syncErr);
      }
    }

    return NextResponse.json({ pods: pods.map(toPublicPod) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertNotSanctionedCountry(req);
    const ctx = await requireAuth(req);
    const body = launchPodSchema.parse(await req.json());
    const customDockerAllowed = isCustomDockerEnabled();
    if (!customDockerAllowed && body.customDockerImage) {
      return NextResponse.json(
        {
          error:
            "Custom Docker image deployments are currently disabled. Please select a curated template.",
        },
        { status: 403 }
      );
    }
    assertAllowedWorkload({
      customDockerImage: body.customDockerImage,
      startupCommands: body.startupCommands,
      customEnvVars: body.customEnvVars,
    });
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    return await withUserPodLaunchLock(ctx.userId, async () => {
      // 1. Fast-fail concurrency guardrail before external API calls
      const maxConcurrentPods = resolveMaxConcurrentPods(
        ctx.profile.max_concurrent_pods
      );
      const activeCount = await countActivePodsForUser(databases, ctx.userId);
      if (activeCount >= maxConcurrentPods) {
        return NextResponse.json(
          {
            error: new PodQuotaExceededError(maxConcurrentPods, activeCount)
              .message,
          },
          { status: 403 }
        );
      }

    // 2. Verify node is Secure-tier and compute retail rate
    const resolvedExecutorId = decodeGpuId(body.executorId);
    if (!resolvedExecutorId) {
      return NextResponse.json(
        { error: "Invalid GPU node identifier. Refresh the marketplace and try again." },
        { status: 400 }
      );
    }

    const [feed, rules] = await Promise.all([
      fetchPublicNodes(),
      getActivePricingRules(),
    ]);
    const secureNodes = buildMarketplaceNodes(feed.nodes || [], rules);
    const node = secureNodes.find((n) => n.id === resolvedExecutorId);
    if (!node) {
      return NextResponse.json(
        {
          error:
            "Selected GPU node is no longer available or does not meet Secure-tier requirements.",
        },
        { status: 409 }
      );
    }

    // 2b. Enforce admin approval requirement for restricted GPU models
    if (isRestrictedGpuModel(node.gpuModel)) {
      const approved = await hasApprovedGpuAccess(
        databases,
        ctx.userId,
        node.gpuModel,
        node.id
      );
      if (!approved) {
        return NextResponse.json(
          {
            error: `Deploying this ${node.gpuModel} node requires admin approval. Please submit an access request from Browse GPUs.`,
          },
          { status: 403 }
        );
      }
    }

    const gpuCount = body.gpuCount || node.availableGpuCount;
    if (gpuCount < node.minRentableGpuCount || gpuCount > node.availableGpuCount) {
      return NextResponse.json(
        {
          error:
            node.minRentableGpuCount === node.availableGpuCount
              ? `This node is only available as a full-host rental (${node.availableGpuCount}x ${node.gpuModel}).`
              : `GPU count must be between ${node.minRentableGpuCount} and ${node.availableGpuCount} for this node.`,
        },
        { status: 400 }
      );
    }
    const wholesaleHrMicro = usdToMicroUsd(node.wholesalePricePerGpuHr * gpuCount);
    const retailHrMicro = usdToMicroUsd(node.retailPricePerGpuHr * gpuCount);

    // 3. Enforce strict prepaid ≥30-minute launch buffer
    const minRequiredMicro = Math.ceil(retailHrMicro * 0.5);
    if (ctx.profile.balance_micro_usd < minRequiredMicro) {
      const neededUsd = (minRequiredMicro / 1_000_000).toFixed(2);
      const currentUsd = (ctx.profile.balance_micro_usd / 1_000_000).toFixed(2);
      return NextResponse.json(
        {
          error: `Insufficient credits. Launching this pod requires at least $${neededUsd} (30 min buffer), but your balance is $${currentUsd}. Top up on the Billing page.`,
        },
        { status: 402 }
      );
    }

    // 4. Resolve upstream template_id (either curated template slug/id, raw UUID, or temporary private template for custom Docker image)
    let resolvedTemplateId = body.templateId || "";
    let matchedCurated = false;
    let isCuratedAiApp = false;
    if (!body.customDockerImage && (body.templateSlug || body.templateId)) {
      const curatedTemplates = await getCuratedTemplates();
      const matched = curatedTemplates.find(
        (t) =>
          (body.templateSlug && t.slug === body.templateSlug) ||
          (body.templateId &&
            (t.$id === body.templateId || t.slug === body.templateId))
      );
      if (matched) {
        resolvedTemplateId = matched.lium_template_id;
        matchedCurated = true;
        isCuratedAiApp = matched.category === "ai_app";
      }
    }
    if (
      !customDockerAllowed &&
      !matchedCurated &&
      resolvedTemplateId.startsWith("custom:")
    ) {
      return NextResponse.json(
        {
          error:
            "Custom Docker image deployments are currently disabled. Please select a curated template.",
        },
        { status: 403 }
      );
    }

    // 5. Resolve user's SSH keys (required for raw GPU pods; zero-SSH ephemeral/platform key for 1-click AI apps)
    if (body.sshKeyIds.length === 0 && !isCuratedAiApp) {
      return NextResponse.json(
        { error: "Select at least one SSH key to deploy a pod." },
        { status: 400 }
      );
    }

    const keyDocs =
      body.sshKeyIds.length > 0
        ? await Promise.all(
            body.sshKeyIds.map(async (keyId) => {
              const doc = (await databases.getDocument(
                databaseId,
                collections.sshKeys,
                keyId
              )) as unknown as SshKeyDoc;
              if (doc.user_id !== ctx.userId) {
                throw new Error("Unauthorized SSH key selection");
              }
              return doc.public_key;
            })
          )
        : [getPlatformSshPublicKey() || generateEphemeralSshPublicKey()];
    let customImageUsed: string | null = null;
    let appAuthToken: string | null = null;

    const needsTempTemplate =
      Boolean(body.customDockerImage) ||
      resolvedTemplateId.startsWith("custom:");

    if (needsTempTemplate) {
      const rawImage =
        body.customDockerImage || resolvedTemplateId.replace(/^custom:/, "");
      const { image, tag } = parseImageAndTag(rawImage);
      customImageUsed = `${image}:${tag}`;

      const prepared = prepareTemplateEnvironment(image, body.customEnvVars);
      appAuthToken = prepared.appAuthToken;

      const tempTpl = await createTemporaryTemplate({
        name: `voltgpu-${body.podName}-${Date.now()}`,
        docker_image: image,
        docker_image_tag: tag,
        environment: prepared.environment,
        internal_ports:
          body.customPorts && body.customPorts.length > 0
            ? body.customPorts
            : [22, 8888],
        startup_commands: body.startupCommands || undefined,
      });
      resolvedTemplateId = tempTpl.id;
    }

    if (!resolvedTemplateId) {
      return NextResponse.json(
        {
          error: customDockerAllowed
            ? "Select a curated template or provide a custom Docker image."
            : "Select a curated template to deploy.",
        },
        { status: 400 }
      );
    }

    // 5b. Resolve optional persistent volume (ownership checked)
    let resolvedLiumVolumeId: string | undefined;
    if (body.volumeId) {
      const volDoc = (await databases.getDocument(
        databaseId,
        collections.volumes,
        body.volumeId
      )) as unknown as VolumeDoc;
      if (volDoc.user_id !== ctx.userId || volDoc.status !== "active") {
        return NextResponse.json(
          { error: "Selected persistent volume is invalid or unavailable." },
          { status: 403 }
        );
      }
      resolvedLiumVolumeId = volDoc.lium_volume_id;
    }

    // 5c. Resolve optional backup to restore on launch (ownership checked)
    let resolvedLiumBackupLogId: string | undefined;
    if (body.backupId) {
      const backupDoc = (await databases.getDocument(
        databaseId,
        collections.backups,
        body.backupId
      )) as unknown as BackupDoc;
      if (backupDoc.user_id !== ctx.userId || backupDoc.status !== "completed") {
        return NextResponse.json(
          { error: "Selected backup is invalid or not completed yet." },
          { status: 403 }
        );
      }
      resolvedLiumBackupLogId = backupDoc.lium_backup_log_id;
    }

    // 6. Reserve quota slot in DB before calling upstream rentPod (prevents multi-instance races)
    const reservation = await reservePodQuotaSlot(databases, {
      userId: ctx.userId,
      maxConcurrentPods: ctx.profile.max_concurrent_pods,
      executorId: node.id,
      podName: body.podName,
      gpuModel: node.gpuModel,
      gpuCount,
      templateId: resolvedTemplateId,
      templateName: body.templateName || customImageUsed || "Custom",
      customImage: customImageUsed,
      wholesaleRateHrMicroUsd: wholesaleHrMicro,
      retailRateHrMicroUsd: retailHrMicro,
    });

    // 7. Rent on Lium tagged with X-Customer-Ref: ctx.userId
    let liumPod;
    try {
      liumPod = await rentPod(node.id, ctx.userId, {
        pod_name: body.podName,
        template_id: resolvedTemplateId,
        gpu_count: gpuCount,
        volume_id: resolvedLiumVolumeId,
        enable_volume_encryption: resolvedLiumVolumeId
          ? body.enableVolumeEncryption
          : undefined,
        enable_backups: body.enableBackups,
        backup_log_id: resolvedLiumBackupLogId,
        restore_path: resolvedLiumBackupLogId
          ? !body.restorePath || body.restorePath === "/root"
            ? "/root/restored"
            : body.restorePath
          : undefined,
        user_public_key: withPlatformSshKey(keyDocs),
        enable_jupyter: body.enableJupyter,
        expected_price_per_gpu_hour: node.wholesalePricePerGpuHr,
      });
    } catch (rentErr) {
      await releasePodQuotaSlot(databases, reservation.docId);
      const errMsg =
        rentErr instanceof Error ? rentErr.message : "Unknown provisioning error";
      void sendOperatorAlert({
        category: "pod_fault",
        severity: "critical",
        icon: "🚨",
        title: "Pod Provisioning Failed",
        subtitle: `${body.podName} (${gpuCount}x ${node.gpuModel})`,
        message: errMsg.slice(0, 600),
        fields: {
          User: ctx.email || ctx.userId,
          GPU: `${gpuCount}x ${node.gpuModel}`,
          "Node ID": node.id,
          Template: body.templateName || customImageUsed || resolvedTemplateId,
        },
        fieldsFirst: true,
      }).catch(() => {});
      throw rentErr;
    }

    const nowIso = new Date().toISOString();
    const podUpdateData = {
      lium_pod_id: liumPod.id,
      status: mapLiumStatus(liumPod.status || "starting"),
      ssh_command: liumPod.ssh_connect_cmd || liumPod.starting_ssh_connect_cmd || null,
      jupyter_url: liumPod.jupyter_url || null,
      ports_json: liumPod.ports_mapping
        ? JSON.stringify(liumPod.ports_mapping)
        : null,
      started_at: nowIso,
      last_billed_at: nowIso,
    };

    let savedPod;
    if (appAuthToken) {
      try {
        savedPod = await databases.updateDocument(
          databaseId,
          collections.pods,
          reservation.docId,
          {
            ...podUpdateData,
            app_auth_token: appAuthToken,
          }
        );
      } catch (docErr) {
        // Gracefully handle environments where setup-appwrite.mjs hasn't added app_auth_token yet
        const msg = docErr instanceof Error ? docErr.message : "";
        if (msg.toLowerCase().includes("app_auth_token") || msg.toLowerCase().includes("unknown attribute")) {
          savedPod = await databases.updateDocument(
            databaseId,
            collections.pods,
            reservation.docId,
            podUpdateData
          );
        } else {
          throw docErr;
        }
      }
    } else {
      savedPod = await databases.updateDocument(
        databaseId,
        collections.pods,
        reservation.docId,
        podUpdateData
      );
    }

    return NextResponse.json(
      {
        pod: toPublicPod(savedPod as unknown as PodDoc),
        ...(appAuthToken ? { appAuthToken } : {}),
      },
      { status: 201 }
    );
    });
  } catch (err) {
    if (err instanceof PodQuotaExceededError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    return handleApiError(err);
  }
}
