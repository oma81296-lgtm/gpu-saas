import { NextRequest, NextResponse } from "next/server";
import { ID, Query } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, type GpuAccessRequestDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { sendOperatorAlert } from "@/lib/alerts";
import { getCanonicalRestrictedGpuModel } from "@/lib/gpu-access";
import { decodeGpuId, encodeGpuId } from "@/lib/gpu-id";

const createGpuRequestSchema = z.object({
  executorId: z.string().trim().min(1, "GPU node identifier is required"),
  nodeLocation: z.string().trim().max(128).optional().default(""),
  gpuModel: z.string().trim().min(1, "GPU model is required").max(128),
  gpuCount: z.number().int().min(1).max(64).default(1),
  organization: z.string().trim().max(255).optional().default(""),
  estimatedDuration: z
    .string()
    .trim()
    .min(1, "Estimated duration is required")
    .max(128),
  estimatedBudgetUsd: z.string().trim().max(128).optional().default(""),
  useCase: z
    .string()
    .trim()
    .min(15, "Please describe your workload/use case (at least 15 characters)")
    .max(2000),
});

function toPublicGpuRequest(doc: GpuAccessRequestDoc) {
  const { executor_id, ...rest } = doc;
  return {
    ...rest,
    nodeId: executor_id ? encodeGpuId(executor_id) : null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const { databases } = createAdminAppwrite();

    const res = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.gpuAccessRequests,
      [
        Query.equal("user_id", ctx.userId),
        Query.orderDesc("$createdAt"),
        Query.limit(50),
      ]
    );

    const requests = (res.documents as unknown as GpuAccessRequestDoc[]).map(
      toPublicGpuRequest
    );
    return NextResponse.json({ requests });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const body = createGpuRequestSchema.parse(await req.json());

    const canonicalModel = getCanonicalRestrictedGpuModel(body.gpuModel);
    if (!canonicalModel) {
      return NextResponse.json(
        {
          error:
            "This GPU model does not require an access request — you can deploy it directly.",
        },
        { status: 400 }
      );
    }

    const resolvedExecutorId = decodeGpuId(body.executorId);
    if (!resolvedExecutorId) {
      return NextResponse.json(
        {
          error:
            "Invalid GPU node identifier. Please refresh the page and try again.",
        },
        { status: 400 }
      );
    }

    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    // Prevent duplicate pending requests or requesting an already approved node
    const existingRes = await databases.listDocuments(
      databaseId,
      collections.gpuAccessRequests,
      [
        Query.equal("user_id", ctx.userId),
        Query.equal("executor_id", resolvedExecutorId),
        Query.equal("status", ["pending", "approved"]),
        Query.limit(10),
      ]
    );
    const existingDocs = existingRes.documents as unknown as GpuAccessRequestDoc[];

    const alreadyApproved = existingDocs.find((d) => d.status === "approved");
    if (alreadyApproved) {
      return NextResponse.json(
        {
          error: `You are already approved to deploy this ${canonicalModel} node. Refresh the page to deploy.`,
        },
        { status: 409 }
      );
    }

    const alreadyPending = existingDocs.find((d) => d.status === "pending");
    if (alreadyPending) {
      return NextResponse.json(
        {
          error: `You already have a pending access request for this ${canonicalModel} node. Our team will review it shortly.`,
          request: toPublicGpuRequest(alreadyPending),
        },
        { status: 409 }
      );
    }

    const created = (await databases.createDocument(
      databaseId,
      collections.gpuAccessRequests,
      ID.unique(),
      {
        user_id: ctx.userId,
        user_email: ctx.email || null,
        user_name: ctx.name || null,
        executor_id: resolvedExecutorId,
        node_location: body.nodeLocation || null,
        gpu_model: canonicalModel,
        gpu_count: body.gpuCount,
        organization: body.organization || null,
        use_case: body.useCase,
        estimated_duration: body.estimatedDuration,
        estimated_budget_usd: body.estimatedBudgetUsd || null,
        status: "pending",
        admin_note: null,
        reviewed_by: null,
        reviewed_at: null,
      }
    )) as unknown as GpuAccessRequestDoc;

    // Notify operator via Discord / Telegram / Email if configured
    void sendOperatorAlert({
      category: "support",
      severity: "info",
      icon: "🔐",
      title: "New Restricted GPU Access Request",
      subtitle: `${body.gpuCount}x ${canonicalModel}${body.nodeLocation ? ` (${body.nodeLocation})` : ""}`,
      subtitleLabel: "Requested Node",
      message: body.useCase.slice(0, 600),
      fields: {
        User: ctx.name
          ? `${ctx.name} (${ctx.email || ctx.userId})`
          : ctx.email || ctx.userId,
        GPU: `${body.gpuCount}x ${canonicalModel}`,
        Location: body.nodeLocation || "—",
        "Node ID": resolvedExecutorId,
        Organization: body.organization || "—",
        Duration: body.estimatedDuration,
        Budget: body.estimatedBudgetUsd || "—",
        "Request ID": created.$id,
      },
      fieldsFirst: true,
    }).catch(() => {});

    return NextResponse.json(
      { request: toPublicGpuRequest(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
