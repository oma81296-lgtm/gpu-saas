import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, PodDoc, UserProfileDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";

export interface AdminPodRow {
  id: string;
  name: string;
  userId: string;
  userEmail: string;
  userName: string;
  gpuModel: string;
  gpuCount: number;
  templateName: string;
  status: PodDoc["status"];
  retailRateHrMicroUsd: number;
  totalBilledMicroUsd: number;
  startedAt: string;
  stoppedAt: string | null;
  stopReason: string | null;
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const statusFilter = (
      req.nextUrl.searchParams.get("status") || "active"
    ).toLowerCase();
    const search = (req.nextUrl.searchParams.get("search") || "")
      .trim()
      .toLowerCase();

    const queries: string[] = [Query.orderDesc("started_at"), Query.limit(200)];
    if (statusFilter === "active") {
      queries.unshift(Query.equal("status", ["starting", "running"]));
    } else if (statusFilter === "stopped") {
      queries.unshift(Query.equal("status", ["stopped", "failed", "fault_closed"]));
    }

    const [podsRes, profilesRes] = await Promise.all([
      databases.listDocuments(databaseId, collections.pods, queries),
      databases.listDocuments(databaseId, collections.userProfiles, [
        Query.limit(500),
      ]),
    ]);

    const profiles = profilesRes.documents as unknown as UserProfileDoc[];
    const profileByUserId = new Map(profiles.map((p) => [p.user_id, p]));

    const pods = podsRes.documents as unknown as PodDoc[];
    let rows: AdminPodRow[] = pods.map((pod) => {
      const profile = profileByUserId.get(pod.user_id);
      return {
        id: pod.$id,
        name: pod.name,
        userId: pod.user_id,
        userEmail: profile?.email || pod.user_id,
        userName: profile?.name || "",
        gpuModel: pod.gpu_model,
        gpuCount: pod.gpu_count,
        templateName: pod.template_name || "Custom",
        status: pod.status,
        retailRateHrMicroUsd: pod.retail_rate_hr_micro_usd,
        totalBilledMicroUsd: pod.total_billed_micro_usd,
        startedAt: pod.started_at,
        stoppedAt: pod.stopped_at || null,
        stopReason: pod.stop_reason || null,
      };
    });

    if (search) {
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          r.id.toLowerCase().includes(search) ||
          r.userEmail.toLowerCase().includes(search) ||
          r.userName.toLowerCase().includes(search) ||
          r.userId.toLowerCase().includes(search) ||
          r.gpuModel.toLowerCase().includes(search) ||
          r.templateName.toLowerCase().includes(search)
      );
    }

    return NextResponse.json({
      total: rows.length,
      pods: rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
