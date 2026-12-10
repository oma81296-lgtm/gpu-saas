import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, VolumeDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { getLiumVolumeCosts, isLiumConfigured } from "@/lib/lium/client";
import { getActivePricingRules, getStorageMarkupPercent } from "@/lib/pricing";

const HIGH_EGRESS_DAILY_WARNING_USD = 10;

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const daysParam = Number(req.nextUrl.searchParams.get("days") || "30");
    const days = Number.isFinite(daysParam)
      ? Math.min(90, Math.max(1, Math.trunc(daysParam)))
      : 30;

    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    // Include both active and deleted volumes so historical costs remain visible
    const [volRes, rules] = await Promise.all([
      databases.listDocuments(databaseId, collections.volumes, [
        Query.equal("user_id", ctx.userId),
        Query.limit(200),
      ]),
      getActivePricingRules(),
    ]);

    const userVolumes = volRes.documents as unknown as VolumeDoc[];
    if (userVolumes.length === 0 || !isLiumConfigured()) {
      return NextResponse.json({
        days,
        rows: [],
        highEgressWarning: false,
        maxDailyEgressUsd: 0,
      });
    }

    const volByLiumId = new Map(userVolumes.map((v) => [v.lium_volume_id, v]));
    const storageMarkup = getStorageMarkupPercent(rules);
    const multiplier = 1 + storageMarkup / 100;

    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - days * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const rawCosts = await getLiumVolumeCosts({ startDate, endDate });

    const dailyEgressTotals = new Map<string, number>();
    const rows = rawCosts
      .filter((row) => volByLiumId.has(row.volume_id))
      .map((row) => {
        const vol = volByLiumId.get(row.volume_id)!;
        const date = (row.date || "").slice(0, 10);
        const storageUsd = Number(
          (Number(row.custom_storage_cost ?? 0) * multiplier).toFixed(4)
        );
        const egressUsd = Number(
          (Number(row.egress_cost ?? 0) * multiplier).toFixed(4)
        );
        const totalUsd = Number(
          (Number(row.chargeable_cost ?? 0) * multiplier).toFixed(4)
        );

        dailyEgressTotals.set(
          date,
          (dailyEgressTotals.get(date) || 0) + egressUsd
        );

        return {
          date,
          volumeId: vol.$id,
          volumeName: vol.name,
          volumeStatus: vol.status,
          storageUsd,
          egressUsd,
          totalUsd,
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    let maxDailyEgressUsd = 0;
    for (const total of dailyEgressTotals.values()) {
      if (total > maxDailyEgressUsd) maxDailyEgressUsd = total;
    }
    maxDailyEgressUsd = Number(maxDailyEgressUsd.toFixed(4));

    return NextResponse.json({
      days,
      rows,
      highEgressWarning: maxDailyEgressUsd >= HIGH_EGRESS_DAILY_WARNING_USD,
      maxDailyEgressUsd,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
