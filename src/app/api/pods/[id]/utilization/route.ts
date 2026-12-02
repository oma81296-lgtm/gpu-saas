import { NextRequest, NextResponse } from "next/server";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { getPodGpuUtilization, isLiumConfigured } from "@/lib/lium/client";

export interface NormalizedPodUtilization {
  cpu: {
    utilization: number;
    limit: number | null;
  } | null;
  memory: {
    usedBytes: number;
    limitBytes: number;
    utilization: number;
  } | null;
  storage: {
    usedBytes: number;
    totalBytes: number;
    availableBytes: number;
    utilization: number;
    mountPoint: string;
  } | null;
  volume: {
    usedBytes: number;
    totalBytes: number;
    availableBytes: number;
    utilization: number;
    mountPoint: string;
  } | null;
  gpus: Array<{
    index: number;
    utilization: number;
    memoryUtilization: number;
  }>;
}

function asNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function sanitizeMountPoint(raw: unknown, fallback: string): string {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  // Never expose upstream internal mount names like /lium-cipher
  if (/lium/i.test(raw)) return fallback;
  return raw;
}

function normalizeUtilization(
  raw: Record<string, unknown> | null
): NormalizedPodUtilization | null {
  if (!raw || typeof raw !== "object") return null;

  const cpuObj =
    raw.cpu && typeof raw.cpu === "object"
      ? (raw.cpu as Record<string, unknown>)
      : null;
  const memObj =
    raw.memory && typeof raw.memory === "object"
      ? (raw.memory as Record<string, unknown>)
      : null;
  const storObj =
    raw.storage && typeof raw.storage === "object"
      ? (raw.storage as Record<string, unknown>)
      : null;
  const volObj =
    raw.volume && typeof raw.volume === "object"
      ? (raw.volume as Record<string, unknown>)
      : null;
  const gpuArr = Array.isArray(raw.gpu)
    ? (raw.gpu as Array<Record<string, unknown>>)
    : Array.isArray(raw.gpus)
      ? (raw.gpus as Array<Record<string, unknown>>)
      : [];

  // Lium reports storage & volume sizes in KiB (e.g. 24641536 ≈ 23.5 GiB),
  // while memory is reported in bytes.
  const kibToBytes = (kib: number) => Math.max(0, kib * 1024);

  return {
    cpu: cpuObj
      ? {
          utilization: Number(asNum(cpuObj.utilization).toFixed(2)),
          limit: cpuObj.limit != null ? asNum(cpuObj.limit) : null,
        }
      : null,
    memory: memObj
      ? {
          usedBytes: Math.max(0, asNum(memObj.used)),
          limitBytes: Math.max(0, asNum(memObj.limit)),
          utilization: Number(asNum(memObj.utilization).toFixed(2)),
        }
      : null,
    storage: storObj
      ? {
          usedBytes: kibToBytes(asNum(storObj.used)),
          totalBytes: kibToBytes(asNum(storObj.total)),
          availableBytes: kibToBytes(asNum(storObj.available)),
          utilization: Number(asNum(storObj.utilization).toFixed(2)),
          mountPoint: sanitizeMountPoint(storObj.mount_point, "/"),
        }
      : null,
    volume: volObj
      ? {
          usedBytes: kibToBytes(asNum(volObj.used)),
          totalBytes: kibToBytes(asNum(volObj.total)),
          availableBytes: kibToBytes(asNum(volObj.available)),
          utilization: Number(asNum(volObj.utilization).toFixed(2)),
          mountPoint: sanitizeMountPoint(volObj.mount_point, "/root"),
        }
      : null,
    gpus: gpuArr.map((g, idx) => ({
      index: idx + 1,
      utilization: Number(asNum(g.utilization).toFixed(2)),
      memoryUtilization: Number(
        asNum(g.memory ?? g.memory_utilization ?? g.vram_utilization).toFixed(2)
      ),
    })),
  };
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

    if (pod.status !== "running" || !isLiumConfigured()) {
      return NextResponse.json({
        podId: pod.$id,
        status: pod.status,
        updatedAt: new Date().toISOString(),
        utilization: null,
      });
    }

    const raw = await getPodGpuUtilization(pod.lium_pod_id);
    return NextResponse.json({
      podId: pod.$id,
      status: pod.status,
      updatedAt: new Date().toISOString(),
      utilization: normalizeUtilization(raw),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
