import { Databases, Query } from "node-appwrite";
import { APPWRITE_CONFIG, type GpuAccessRequestDoc } from "@/lib/appwrite/config";
import { isRestrictedGpuModel } from "@/lib/gpu-access";
import { encodeGpuId } from "@/lib/gpu-id";

export interface UserGpuAccessSummary {
  /** Opaque `gpu_...` node IDs the user is approved to deploy */
  approvedNodeIds: string[];
  /** Opaque `gpu_...` node IDs the user currently has a pending request for */
  pendingNodeIds: string[];
}

/**
 * Fetch the opaque `gpu_...` node IDs that a user has been approved for
 * or currently has a pending access request for.
 */
export async function getUserGpuAccessSummary(
  databases: Databases,
  userId: string
): Promise<UserGpuAccessSummary> {
  try {
    const res = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.gpuAccessRequests,
      [
        Query.equal("user_id", userId),
        Query.equal("status", ["approved", "pending"]),
        Query.limit(100),
      ]
    );
    const docs = res.documents as unknown as GpuAccessRequestDoc[];
    const approvedSet = new Set<string>();
    const pendingSet = new Set<string>();

    for (const doc of docs) {
      if (!doc.executor_id) continue;
      const opaqueId = encodeGpuId(doc.executor_id);
      if (doc.status === "approved") {
        approvedSet.add(opaqueId);
      } else if (doc.status === "pending") {
        pendingSet.add(opaqueId);
      }
    }

    for (const id of approvedSet) {
      pendingSet.delete(id);
    }

    return {
      approvedNodeIds: Array.from(approvedSet),
      pendingNodeIds: Array.from(pendingSet),
    };
  } catch {
    return { approvedNodeIds: [], pendingNodeIds: [] };
  }
}

/**
 * Check whether a user is approved to deploy a specific restricted GPU node
 * (identified by its raw upstream Lium executor UUID).
 */
export async function hasApprovedGpuAccess(
  databases: Databases,
  userId: string,
  gpuModel: string,
  executorId: string
): Promise<boolean> {
  if (!isRestrictedGpuModel(gpuModel)) return true;

  try {
    const res = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.gpuAccessRequests,
      [
        Query.equal("user_id", userId),
        Query.equal("executor_id", executorId),
        Query.equal("status", "approved"),
        Query.limit(1),
      ]
    );
    return res.total > 0;
  } catch {
    return false;
  }
}
