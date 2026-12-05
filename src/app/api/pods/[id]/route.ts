import { NextRequest, NextResponse } from "next/server";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { applyLedgerTransaction } from "@/lib/ledger";
import {
  deleteLiumPod,
  getLiumPod,
  isLiumConfigured,
  LiumApiError,
} from "@/lib/lium/client";
import { toPublicPod } from "@/lib/public-docs";

function mapLiumStatus(status?: string): PodDoc["status"] {
  const s = (status || "").toLowerCase();
  if (s === "running" || s === "active" || s === "ready") return "running";
  if (
    s === "starting" ||
    s === "pending" ||
    s === "creating" ||
    s === "provisioning" ||
    s === "pulling" ||
    s === "booting" ||
    s === "queued"
  ) {
    return "starting";
  }
  if (s === "failed" || s === "error") return "failed";
  if (
    s === "stopped" ||
    s === "terminated" ||
    s === "deleted" ||
    s === "removed" ||
    s === "closed" ||
    s === "exited"
  ) {
    return "stopped";
  }
  return "starting";
}

function extractIpFromSsh(sshCommand?: string | null): string | null {
  if (!sshCommand) return null;
  const match = sshCommand.match(/@([a-zA-Z0-9._:-]+)/);
  return match ? match[1] : null;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const pod = (await databases.getDocument(
      databaseId,
      collections.pods,
      id
    )) as unknown as PodDoc;

    if (pod.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    let liveMeta: Record<string, unknown> | null = null;

    if (
      (pod.status === "starting" || pod.status === "running") &&
      isLiumConfigured()
    ) {
      try {
        const live = (await getLiumPod(pod.lium_pod_id)) as unknown as Record<
          string,
          unknown
        >;
        const nextStatus = mapLiumStatus(
          typeof live.status === "string" ? live.status : undefined
        );
        const nextSsh =
          (typeof live.ssh_connect_cmd === "string" && live.ssh_connect_cmd) ||
          (typeof live.starting_ssh_connect_cmd === "string" &&
            live.starting_ssh_connect_cmd) ||
          pod.ssh_command ||
          null;
        const nextJupyter =
          (typeof live.jupyter_url === "string" && live.jupyter_url) ||
          pod.jupyter_url ||
          null;
        const nextPorts =
          live.ports_mapping && typeof live.ports_mapping === "object"
            ? JSON.stringify(live.ports_mapping)
            : pod.ports_json || null;

        if (
          nextStatus !== pod.status ||
          nextSsh !== pod.ssh_command ||
          nextJupyter !== pod.jupyter_url ||
          nextPorts !== pod.ports_json
        ) {
          await databases.updateDocument(databaseId, collections.pods, pod.$id, {
            status: nextStatus,
            ssh_command: nextSsh,
            jupyter_url: nextJupyter,
            ports_json: nextPorts,
          });
          pod.status = nextStatus;
          pod.ssh_command = nextSsh;
          pod.jupyter_url = nextJupyter;
          pod.ports_json = nextPorts;
        }

        const executor =
          live.executor && typeof live.executor === "object"
            ? (live.executor as Record<string, unknown>)
            : null;
        const specs =
          executor?.specs && typeof executor.specs === "object"
            ? (executor.specs as Record<string, unknown>)
            : null;
        const loc =
          executor?.location && typeof executor.location === "object"
            ? (executor.location as Record<string, unknown>)
            : null;
        const tpl =
          live.template && typeof live.template === "object"
            ? (live.template as Record<string, unknown>)
            : null;
        const vol =
          live.volume && typeof live.volume === "object"
            ? (live.volume as Record<string, unknown>)
            : null;
        const gpuSpecs =
          specs?.gpu && typeof specs.gpu === "object"
            ? (specs.gpu as Record<string, unknown>)
            : null;

        const locationParts = [loc?.city, loc?.country].filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0
        );
        const dockerImg =
          typeof tpl?.docker_image === "string"
            ? tpl.docker_image_tag
              ? `${tpl.docker_image}:${tpl.docker_image_tag}`
              : tpl.docker_image
            : null;
        const tplEnv =
          tpl?.environment && typeof tpl.environment === "object"
            ? (tpl.environment as Record<string, unknown>)
            : null;
        const liveEnvAuth =
          typeof tplEnv?.AI_TOOLKIT_AUTH === "string" && tplEnv.AI_TOOLKIT_AUTH.trim()
            ? tplEnv.AI_TOOLKIT_AUTH.trim()
            : null;

        liveMeta = {
          ipAddress:
            (typeof executor?.executor_ip_address === "string" &&
              executor.executor_ip_address) ||
            extractIpFromSsh(pod.ssh_command),
          location: locationParts.length > 0 ? locationParts.join(", ") : null,
          cpuName:
            (typeof live.cpu_name === "string" && live.cpu_name) ||
            (specs?.cpu &&
              typeof (specs.cpu as Record<string, unknown>).model === "string" &&
              ((specs.cpu as Record<string, unknown>).model as string)) ||
            null,
          cpuCount:
            typeof live.cpu_count === "number"
              ? live.cpu_count
              : specs?.cpu &&
                  typeof (specs.cpu as Record<string, unknown>).count ===
                    "number"
                ? ((specs.cpu as Record<string, unknown>).count as number)
                : null,
          ramTotalGb:
            typeof live.ram_total === "number"
              ? Number((live.ram_total / (1024 * 1024)).toFixed(1))
              : null,
          uploadMbps:
            typeof executor?.effective_upload_speed_mbps === "number"
              ? Number(executor.effective_upload_speed_mbps.toFixed(1))
              : null,
          downloadMbps:
            typeof executor?.effective_download_speed_mbps === "number"
              ? Number(executor.effective_download_speed_mbps.toFixed(1))
              : null,
          volumeEncryption:
            typeof live.volume_encryption_status === "string"
              ? live.volume_encryption_status
              : live.enable_volume_encryption === true
                ? "ENABLED"
                : "DISABLED",
          localVolumePath:
            typeof live.local_volume_path === "string" &&
            !live.local_volume_path.toLowerCase().includes("lium")
              ? live.local_volume_path
              : "/root",
          volumeLimitGb:
            typeof live.volume_limit_gb === "number"
              ? live.volume_limit_gb
              : null,
          attachedVolumeName:
            typeof vol?.name === "string" ? vol.name : null,
          attachedVolumePath: vol ? "/mnt" : null,
          dockerImage: dockerImg,
          appAuthToken: pod.app_auth_token || liveEnvAuth || null,
          gpuDriver:
            typeof gpuSpecs?.driver === "string" ? gpuSpecs.driver : null,
          phase: typeof live.phase === "string" ? live.phase : null,
          createProgress:
            live.create_progress && typeof live.create_progress === "object"
              ? live.create_progress
              : null,
        };
      } catch (err) {
        if (err instanceof LiumApiError && err.status === 404) {
          // Pod no longer exists upstream
          liveMeta = {
            ipAddress: extractIpFromSsh(pod.ssh_command),
            appAuthToken: pod.app_auth_token || null,
          };
        }
      }
    } else {
      liveMeta = {
        ipAddress: extractIpFromSsh(pod.ssh_command),
        appAuthToken: pod.app_auth_token || null,
      };
    }

    return NextResponse.json({
      pod: toPublicPod(pod),
      liveMeta,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const pod = (await databases.getDocument(
      databaseId,
      collections.pods,
      id
    )) as unknown as PodDoc;

    if (pod.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    if (pod.status === "stopped" || pod.status === "fault_closed") {
      return NextResponse.json({ pod: toPublicPod(pod), alreadyStopped: true });
    }

    // Terminate on Lium (ignore 404 if already gone)
    try {
      await deleteLiumPod(pod.lium_pod_id);
    } catch (err) {
      if (!(err instanceof LiumApiError && err.status === 404)) {
        throw err;
      }
    }

    // Final per-second billing settlement
    const now = new Date();
    const lastBilledMs = new Date(pod.last_billed_at).getTime();
    const elapsedSec = Math.max(0, Math.floor((now.getTime() - lastBilledMs) / 1000));
    const finalCharge = Math.floor(
      (elapsedSec * pod.retail_rate_hr_micro_usd) / 3600
    );

    if (finalCharge > 0) {
      await applyLedgerTransaction({
        userId: pod.user_id,
        type: "pod_usage",
        amountMicroUsd: -finalCharge,
        referenceId: `final_${pod.$id}`,
        podId: pod.$id,
        note: `Final settlement (${elapsedSec}s) on ${pod.name}`,
      });
    }

    const updated = await databases.updateDocument(
      databaseId,
      collections.pods,
      pod.$id,
      {
        status: "stopped",
        stopped_at: now.toISOString(),
        last_billed_at: now.toISOString(),
        total_billed_micro_usd: pod.total_billed_micro_usd + finalCharge,
        stop_reason: "user_terminated",
      }
    );

    return NextResponse.json({ pod: toPublicPod(updated as unknown as PodDoc) });
  } catch (err) {
    return handleApiError(err);
  }
}
