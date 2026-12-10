import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  CreditLedgerDoc,
  PodDoc,
} from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import {
  getPartnerRentals,
  getPodGpuUtilization,
  isLiumConfigured,
  listLiumPods,
  sanitizeCustomerRef,
} from "@/lib/lium/client";

function extractGpuUtilPercent(raw: Record<string, unknown> | null): number | null {
  if (!raw) return null;
  const direct =
    raw.gpu_utilization ??
    raw.utilization ??
    raw.avg_gpu_utilization ??
    raw.gpu_util;
  if (typeof direct === "number" && Number.isFinite(direct)) {
    return Math.round(direct);
  }
  const gpus = raw.gpus ?? raw.data;
  if (Array.isArray(gpus) && gpus.length > 0) {
    const vals = gpus
      .map((g) => {
        if (!g || typeof g !== "object") return null;
        const rec = g as Record<string, unknown>;
        const v = rec.gpu_utilization ?? rec.utilization ?? rec.util;
        return typeof v === "number" ? v : null;
      })
      .filter((v): v is number => v !== null);
    if (vals.length > 0) {
      return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
  }
  return null;
}

const PODS_BATCH_SIZE = 200;
const MAX_PODS_DOCS = 2000;
const LEDGER_BATCH_SIZE = 500;
const MAX_LEDGER_DOCS = 20_000;
const DAY_MS = 86_400_000;

async function listAllDocuments<T extends { $id: string }>(
  databases: ReturnType<typeof createAdminAppwrite>["databases"],
  databaseId: string,
  collectionId: string,
  baseQueries: string[],
  batchSize: number,
  maxDocs: number
): Promise<{ docs: T[]; truncated: boolean }> {
  const docs: T[] = [];
  let cursor: string | null = null;
  let truncated = false;

  while (docs.length < maxDocs) {
    const limit = Math.min(batchSize, maxDocs - docs.length);
    const queries = [...baseQueries, Query.limit(limit)];
    if (cursor) queries.push(Query.cursorAfter(cursor));

    const res = await databases.listDocuments(databaseId, collectionId, queries);
    const batch = res.documents as unknown as T[];
    if (batch.length === 0) break;

    docs.push(...batch);
    if (batch.length < limit) break;

    cursor = batch[batch.length - 1].$id;
    if (docs.length >= maxDocs) {
      truncated = true;
      break;
    }
  }

  return { docs, truncated };
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const daysParam = Number(req.nextUrl.searchParams.get("days") || "30");
    const days = Math.min(
      366,
      Math.max(1, Number.isFinite(daysParam) ? Math.trunc(daysParam) : 30)
    );
    const includeLive = req.nextUrl.searchParams.get("includeLive") !== "0";

    const now = new Date();
    const nowMs = now.getTime();
    const sinceDate = new Date(nowMs - (days - 1) * DAY_MS);
    const sinceDay = sinceDate.toISOString().slice(0, 10);
    const untilDay = now.toISOString().slice(0, 10);
    const sinceIso = `${sinceDay}T00:00:00.000Z`;
    const sinceMs = Date.parse(sinceIso);

    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const [podsPage, ledgerPage] = await Promise.all([
      listAllDocuments<PodDoc>(
        databases,
        databaseId,
        collections.pods,
        [Query.equal("user_id", ctx.userId), Query.orderDesc("started_at")],
        PODS_BATCH_SIZE,
        MAX_PODS_DOCS
      ),
      listAllDocuments<CreditLedgerDoc>(
        databases,
        databaseId,
        collections.creditLedger,
        [
          Query.equal("user_id", ctx.userId),
          Query.equal("type", "pod_usage"),
          Query.greaterThanEqual("$createdAt", sinceIso),
          Query.orderDesc("$createdAt"),
        ],
        LEDGER_BATCH_SIZE,
        MAX_LEDGER_DOCS
      ),
    ]);

    const allPods = podsPage.docs;
    const windowPods = allPods.filter(
      (p) =>
        p.started_at >= sinceIso ||
        p.status === "running" ||
        p.status === "starting" ||
        (p.stopped_at && p.stopped_at >= sinceIso)
    );
    const usageEntries = ledgerPage.docs;

    // Query Lium for verified customer_ref GPU-hours, fault_closes, and live pod telemetry
    // (Never return Lium's wholesale usd_billed to end customers!)
    let liumVerifiedGpuHours: number | null = null;
    let liumVerifiedRentals: number | null = null;
    let liumFaultCloses = 0;
    const livePodStatusMap = new Map<
      string,
      { billingPaused: boolean; nodeOffline: boolean; gpuUtilPercent: number | null }
    >();

    if (isLiumConfigured()) {
      const customerRef = sanitizeCustomerRef(ctx.userId);
      const partnerPromise = getPartnerRentals({
        since: sinceDay,
        until: untilDay,
        groupBy: "customer_ref",
      });

      const livePodsPromise = includeLive
        ? listLiumPods()
        : Promise.resolve(null);

      const [partnerRes, livePodsRes] = await Promise.allSettled([
        partnerPromise,
        livePodsPromise,
      ]);

      if (partnerRes.status === "fulfilled") {
        const row = partnerRes.value.rows.find((r) => r.bucket === customerRef);
        if (row) {
          liumVerifiedGpuHours = Number(row.gpu_hours.toFixed(2));
          liumVerifiedRentals = row.rentals;
          liumFaultCloses = row.fault_closes;
        }
      }

      if (
        includeLive &&
        livePodsRes.status === "fulfilled" &&
        Array.isArray(livePodsRes.value)
      ) {
        const liveById = new Map(livePodsRes.value.map((lp) => [lp.id, lp]));
        const runningUserPods = windowPods.filter(
          (p) => p.status === "running" && liveById.has(p.lium_pod_id)
        );
        await Promise.all(
          runningUserPods.slice(0, 10).map(async (pod) => {
            const lp = liveById.get(pod.lium_pod_id)!;
            const utilRaw = await getPodGpuUtilization(pod.lium_pod_id);
            livePodStatusMap.set(pod.lium_pod_id, {
              billingPaused: Boolean(lp.billing_paused),
              nodeOffline: Boolean(lp.node_offline),
              gpuUtilPercent: extractGpuUtilPercent(utilRaw),
            });
          })
        );
      }
    }

    // Build daily buckets with exact UTC day boundaries
    const dailyBuckets: Array<{
      date: string;
      startMs: number;
      endMs: number;
      retailMicroUsd: number;
      gpuHours: number;
      podsCount: number;
    }> = [];
    const dailyMap = new Map<string, (typeof dailyBuckets)[number]>();

    for (let i = 0; i < days; i++) {
      const dayStartMs = sinceMs + i * DAY_MS;
      const date = new Date(dayStartMs).toISOString().slice(0, 10);
      const bucket = {
        date,
        startMs: dayStartMs,
        endMs: dayStartMs + DAY_MS,
        retailMicroUsd: 0,
        gpuHours: 0,
        podsCount: 0,
      };
      dailyBuckets.push(bucket);
      dailyMap.set(date, bucket);
    }

    // Aggregate ledger spend by day and by pod_id (strictly within [sinceIso, now])
    const ledgerSpendByPod = new Map<string, number>();
    let totalLedgerRetailMicroUsd = 0;

    for (const entry of usageEntries) {
      const amount = Math.abs(entry.amount_micro_usd);
      totalLedgerRetailMicroUsd += amount;

      const day = entry.$createdAt.slice(0, 10);
      const bucket = dailyMap.get(day);
      if (bucket) {
        bucket.retailMicroUsd += amount;
      }

      if (entry.pod_id) {
        ledgerSpendByPod.set(
          entry.pod_id,
          (ledgerSpendByPod.get(entry.pod_id) || 0) + amount
        );
      }
    }

    // Per-GPU-model & per-pod usage stats clamped to [sinceMs, nowMs]
    const byModelMap = new Map<
      string,
      { gpuModel: string; rentals: number; gpuHours: number; retailMicroUsd: number }
    >();
    let computedTotalGpuHours = 0;
    let totalPodWindowSpendMicroUsd = 0;
    let activeBurnRateHrMicroUsd = 0;

    const podRows = windowPods.map((pod) => {
      const podStartMs = new Date(pod.started_at).getTime();
      const podEndMs = pod.stopped_at
        ? new Date(pod.stopped_at).getTime()
        : nowMs;

      const totalDurationMs = Math.max(0, podEndMs - podStartMs);
      const clampedStartMs = Math.max(podStartMs, sinceMs);
      const clampedEndMs = Math.min(podEndMs, nowMs);
      const windowDurationMs = Math.max(0, clampedEndMs - clampedStartMs);

      const durationHours = windowDurationMs / 3_600_000;
      const gpuHours = durationHours * pod.gpu_count;
      computedTotalGpuHours += gpuHours;

      // Attribute spend strictly within the selected window
      let windowBilledMicroUsd: number;
      if (ledgerSpendByPod.has(pod.$id)) {
        windowBilledMicroUsd = ledgerSpendByPod.get(pod.$id)!;
      } else if (podStartMs >= sinceMs) {
        windowBilledMicroUsd = pod.total_billed_micro_usd;
      } else if (totalDurationMs > 0) {
        windowBilledMicroUsd = Math.round(
          pod.total_billed_micro_usd * (windowDurationMs / totalDurationMs)
        );
      } else {
        windowBilledMicroUsd = 0;
      }
      totalPodWindowSpendMicroUsd += windowBilledMicroUsd;

      const liveMeta = livePodStatusMap.get(pod.lium_pod_id);

      // Only actively running, non-paused pods count toward current burn rate
      if (pod.status === "running" && !liveMeta?.billingPaused) {
        activeBurnRateHrMicroUsd += pod.retail_rate_hr_micro_usd;
      }

      // Distribute GPU-hours and active pod count across each UTC day overlapped in window
      if (windowDurationMs > 0) {
        const firstDayIdx = Math.max(
          0,
          Math.floor((clampedStartMs - sinceMs) / DAY_MS)
        );
        const lastDayIdx = Math.min(
          dailyBuckets.length - 1,
          Math.floor((clampedEndMs - 1 - sinceMs) / DAY_MS)
        );
        for (let i = firstDayIdx; i <= lastDayIdx; i++) {
          const dayBucket = dailyBuckets[i];
          const overlapMs = Math.max(
            0,
            Math.min(clampedEndMs, dayBucket.endMs) -
              Math.max(clampedStartMs, dayBucket.startMs)
          );
          if (overlapMs > 0) {
            dayBucket.gpuHours += (overlapMs / 3_600_000) * pod.gpu_count;
            dayBucket.podsCount += 1;
          }
        }
      }

      const modelRow = byModelMap.get(pod.gpu_model) || {
        gpuModel: pod.gpu_model,
        rentals: 0,
        gpuHours: 0,
        retailMicroUsd: 0,
      };
      modelRow.rentals += 1;
      modelRow.gpuHours += gpuHours;
      modelRow.retailMicroUsd += windowBilledMicroUsd;
      byModelMap.set(pod.gpu_model, modelRow);

      return {
        id: pod.$id,
        name: pod.name,
        gpuModel: pod.gpu_model,
        gpuCount: pod.gpu_count,
        templateName: pod.template_name || pod.custom_image || "Custom",
        status: pod.status,
        startedAt: pod.started_at,
        stoppedAt: pod.stopped_at || null,
        durationHours: Number(durationHours.toFixed(2)),
        gpuHours: Number(gpuHours.toFixed(2)),
        retailRateHrMicroUsd: pod.retail_rate_hr_micro_usd,
        totalBilledMicroUsd: windowBilledMicroUsd,
        stopReason: pod.stop_reason || null,
        gpuUtilPercent: liveMeta?.gpuUtilPercent ?? null,
        billingPaused: liveMeta?.billingPaused ?? false,
        nodeOffline: liveMeta?.nodeOffline ?? false,
      };
    });

    const daily = dailyBuckets.map((d) => ({
      date: d.date,
      retailMicroUsd: d.retailMicroUsd,
      gpuHours: Number(d.gpuHours.toFixed(2)),
      podsCount: d.podsCount,
    }));

    const byGpuModel = Array.from(byModelMap.values())
      .map((m) => ({
        ...m,
        gpuHours: Number(m.gpuHours.toFixed(2)),
      }))
      .sort((a, b) => b.retailMicroUsd - a.retailMicroUsd);

    const usedVerifiedGpuHours =
      liumVerifiedGpuHours !== null && liumVerifiedGpuHours > 0;

    // Prefer exact ledger total when ledger entries exist so KPI reconciles with daily bars
    const totalRetailMicroUsd =
      usageEntries.length > 0
        ? totalLedgerRetailMicroUsd
        : totalPodWindowSpendMicroUsd;

    return NextResponse.json({
      window: { days, since: sinceDay, until: untilDay },
      liveTelemetryIncluded: includeLive,
      truncated: podsPage.truncated || ledgerPage.truncated,
      summary: {
        totalRetailMicroUsd,
        gpuHours: usedVerifiedGpuHours
          ? liumVerifiedGpuHours
          : Number(computedTotalGpuHours.toFixed(2)),
        verifiedGpuHours: usedVerifiedGpuHours ? liumVerifiedGpuHours : null,
        totalRentals:
          liumVerifiedRentals !== null && liumVerifiedRentals > 0
            ? liumVerifiedRentals
            : windowPods.length,
        faultCloses: liumFaultCloses,
        activeBurnRateHrMicroUsd,
      },
      daily,
      byGpuModel,
      pods: podRows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
