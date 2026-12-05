import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, UserProfileDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import {
  applyGlobalQuotaToExistingUsers,
  getGlobalDefaultPodQuota,
  MAX_POD_QUOTA,
  MIN_POD_QUOTA,
  setGlobalDefaultPodQuota,
} from "@/lib/pod-quota";

const updateUserQuotaSchema = z.object({
  userId: z.string().min(1),
  maxConcurrentPods: z.number().int().min(MIN_POD_QUOTA).max(MAX_POD_QUOTA),
});

const updateGlobalQuotaSchema = z.object({
  defaultMaxConcurrentPods: z.number().int().min(MIN_POD_QUOTA).max(MAX_POD_QUOTA),
  applyToExistingUsers: z.boolean().optional(),
  includeAdmins: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { databases } = createAdminAppwrite();
    const defaultMaxConcurrentPods = await getGlobalDefaultPodQuota(databases);
    return NextResponse.json({ defaultMaxConcurrentPods });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = updateGlobalQuotaSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();

    const defaultMaxConcurrentPods = await setGlobalDefaultPodQuota(
      databases,
      body.defaultMaxConcurrentPods
    );

    let updatedUsersCount = 0;
    if (body.applyToExistingUsers) {
      updatedUsersCount = await applyGlobalQuotaToExistingUsers(
        databases,
        defaultMaxConcurrentPods,
        { includeAdmins: body.includeAdmins }
      );
    }

    return NextResponse.json({
      ok: true,
      defaultMaxConcurrentPods,
      updatedUsersCount,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = updateUserQuotaSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const existingRes = await databases.listDocuments(
      databaseId,
      collections.userProfiles,
      [Query.equal("user_id", body.userId), Query.limit(1)]
    );

    const profile = existingRes.documents[0] as unknown as UserProfileDoc | undefined;
    if (!profile) {
      return NextResponse.json(
        { error: "User profile not found." },
        { status: 404 }
      );
    }

    const updated = (await databases.updateDocument(
      databaseId,
      collections.userProfiles,
      profile.$id,
      { max_concurrent_pods: body.maxConcurrentPods }
    )) as unknown as UserProfileDoc;

    return NextResponse.json({
      ok: true,
      userId: updated.user_id,
      maxConcurrentPods: updated.max_concurrent_pods,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
