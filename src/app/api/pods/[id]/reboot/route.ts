import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { APPWRITE_CONFIG, PodDoc, VolumeDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { rebootLiumPod } from "@/lib/lium/client";

const rebootBodySchema = z
  .object({
    volumeId: z.string().trim().min(1).max(64).optional(),
  })
  .optional();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    let rawBody: unknown = undefined;
    try {
      const text = await req.text();
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const parsedBody = rebootBodySchema.parse(rawBody);

    const pod = (await databases.getDocument(
      databaseId,
      collections.pods,
      id
    )) as unknown as PodDoc;

    if (pod.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    let liumVolumeId: string | undefined;
    if (parsedBody?.volumeId) {
      const vol = (await databases.getDocument(
        databaseId,
        collections.volumes,
        parsedBody.volumeId
      )) as unknown as VolumeDoc;
      if (
        (vol.user_id !== ctx.userId && ctx.profile.role !== "admin") ||
        vol.status !== "active"
      ) {
        return NextResponse.json(
          { error: "Selected persistent volume is invalid or unavailable." },
          { status: 400 }
        );
      }
      liumVolumeId = vol.lium_volume_id;
    }

    const result = await rebootLiumPod(
      pod.lium_pod_id,
      liumVolumeId ? { volumeId: liumVolumeId } : undefined
    );
    return NextResponse.json({
      ok: true,
      attachedVolumeId: parsedBody?.volumeId || null,
      result,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
