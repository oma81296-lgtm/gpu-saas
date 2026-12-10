import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, type GpuAccessRequestDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { databases } = createAdminAppwrite();
    const statusParam = req.nextUrl.searchParams.get("status");

    const queries: string[] = [Query.orderDesc("$createdAt"), Query.limit(100)];
    if (
      statusParam === "pending" ||
      statusParam === "approved" ||
      statusParam === "rejected"
    ) {
      queries.unshift(Query.equal("status", statusParam));
    }

    const [listRes, pendingRes, approvedRes, rejectedRes] = await Promise.all([
      databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.gpuAccessRequests,
        queries
      ),
      databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.gpuAccessRequests,
        [Query.equal("status", "pending"), Query.limit(1)]
      ),
      databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.gpuAccessRequests,
        [Query.equal("status", "approved"), Query.limit(1)]
      ),
      databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.gpuAccessRequests,
        [Query.equal("status", "rejected"), Query.limit(1)]
      ),
    ]);

    return NextResponse.json({
      requests: listRes.documents as unknown as GpuAccessRequestDoc[],
      counts: {
        pending: pendingRes.total,
        approved: approvedRes.total,
        rejected: rejectedRes.total,
        total: pendingRes.total + approvedRes.total + rejectedRes.total,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
