import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { getUserGpuAccessSummary } from "@/lib/gpu-access-server";
import { resolveMaxConcurrentPods } from "@/lib/pod-quota";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const { databases, users } = createAdminAppwrite();

    const [
      activePodsRes,
      appwriteUser,
      identitiesRes,
      mfaFactors,
      unreadSupportRes,
      adminUnreadSupportRes,
      gpuAccessSummary,
      adminPendingGpuReqRes,
    ] = await Promise.all([
      databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.pods,
        [
          Query.equal("user_id", ctx.userId),
          Query.equal("status", ["starting", "running"]),
          Query.limit(50),
        ]
      ),
      users.get(ctx.userId).catch(() => null),
      users
        .listIdentities([Query.equal("userId", ctx.userId), Query.limit(20)])
        .catch(() => ({ identities: [] })),
      users.listMfaFactors(ctx.userId).catch(() => null),
      databases
        .listDocuments(
          APPWRITE_CONFIG.databaseId,
          APPWRITE_CONFIG.collections.supportTickets,
          [
            Query.equal("user_id", ctx.userId),
            Query.equal("unread_by_user", true),
            Query.limit(1),
          ]
        )
        .catch(() => ({ total: 0 })),
      ctx.profile.role === "admin"
        ? databases
            .listDocuments(
              APPWRITE_CONFIG.databaseId,
              APPWRITE_CONFIG.collections.supportTickets,
              [Query.equal("unread_by_admin", true), Query.limit(1)]
            )
            .catch(() => ({ total: 0 }))
        : Promise.resolve({ total: 0 }),
      getUserGpuAccessSummary(databases, ctx.userId),
      ctx.profile.role === "admin"
        ? databases
            .listDocuments(
              APPWRITE_CONFIG.databaseId,
              APPWRITE_CONFIG.collections.gpuAccessRequests,
              [Query.equal("status", "pending"), Query.limit(1)]
            )
            .catch(() => ({ total: 0 }))
        : Promise.resolve({ total: 0 }),
    ]);

    const activePods = activePodsRes.documents as unknown as PodDoc[];
    const burnRateHrMicroUsd = activePods.reduce(
      (sum, p) => sum + p.retail_rate_hr_micro_usd,
      0
    );

    const identities = (identitiesRes.identities || []).map((ident) => ({
      id: ident.$id,
      provider: ident.provider,
      providerEmail: ident.providerEmail || "",
      createdAt: ident.$createdAt,
    }));

    const hasPassword = Boolean(
      appwriteUser &&
        ((appwriteUser.password && appwriteUser.password.length > 0) ||
          (appwriteUser.passwordUpdate &&
            appwriteUser.passwordUpdate.length > 0))
    );

    return NextResponse.json({
      user: {
        userId: ctx.userId,
        email: ctx.email,
        name: ctx.name,
        role: ctx.profile.role,
        balanceMicroUsd: ctx.profile.balance_micro_usd,
        maxConcurrentPods: resolveMaxConcurrentPods(
          ctx.profile.max_concurrent_pods
        ),
        activePodCount: activePodsRes.total,
        burnRateHrMicroUsd,
        unreadSupportCount: unreadSupportRes.total || 0,
        adminUnreadSupportCount: adminUnreadSupportRes.total || 0,
        approvedGpuNodeIds: gpuAccessSummary.approvedNodeIds,
        pendingGpuRequestNodeIds: gpuAccessSummary.pendingNodeIds,
        adminPendingGpuRequestsCount: adminPendingGpuReqRes.total || 0,
        auth: {
          hasPassword,
          emailVerified: Boolean(appwriteUser?.emailVerification),
          mfaEnabled: Boolean(appwriteUser?.mfa),
          totpEnabled: Boolean(mfaFactors?.totp),
          recoveryCodeEnabled: Boolean(mfaFactors?.recoveryCode),
          identities,
        },
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
