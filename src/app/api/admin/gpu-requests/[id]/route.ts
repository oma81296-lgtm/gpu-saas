import { NextRequest, NextResponse } from "next/server";
import { ID } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, type GpuAccessRequestDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";

const reviewRequestSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  adminNote: z.string().trim().max(1000).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const adminCtx = await requireAdmin(req);
    const { id } = await context.params;
    const body = reviewRequestSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    let existing: GpuAccessRequestDoc;
    try {
      existing = (await databases.getDocument(
        databaseId,
        collections.gpuAccessRequests,
        id
      )) as unknown as GpuAccessRequestDoc;
    } catch {
      throw new AuthError("GPU access request not found", 404);
    }

    const updated = (await databases.updateDocument(
      databaseId,
      collections.gpuAccessRequests,
      id,
      {
        status: body.status,
        admin_note: body.adminNote ?? existing.admin_note ?? null,
        reviewed_by: adminCtx.email || adminCtx.userId,
        reviewed_at: new Date().toISOString(),
      }
    )) as unknown as GpuAccessRequestDoc;

    // Create a targeted in-app notification for the user
    const isApproved = body.status === "approved";
    const noteSuffix = body.adminNote ? ` Note: ${body.adminNote}` : "";
    await databases
      .createDocument(databaseId, collections.notifications, ID.unique(), {
        title: isApproved
          ? `GPU Access Approved: ${existing.gpu_model}`
          : `GPU Access Request Update: ${existing.gpu_model}`,
        message: isApproved
          ? `Your request to deploy ${existing.gpu_model} has been approved! You can now deploy directly from Browse GPUs.${noteSuffix}`
          : `Your access request for ${existing.gpu_model} was not approved at this time.${noteSuffix}`,
        severity: isApproved ? "success" : "warning",
        target_user_id: existing.user_id,
        action_label: isApproved ? "Browse GPUs" : null,
        action_url: isApproved ? "/browse" : null,
        active: true,
        dismissible: true,
        expires_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        created_by: adminCtx.email || adminCtx.userId,
      })
      .catch((notifErr) => {
        console.warn("[admin:gpu-requests] failed to create user notification:", notifErr);
      });

    return NextResponse.json({ request: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
