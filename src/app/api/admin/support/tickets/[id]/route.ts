import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { z } from "zod";
import {
  APPWRITE_CONFIG,
  CreditLedgerDoc,
  PodDoc,
  SupportMessageDoc,
  SupportTicketDoc,
  UserProfileDoc,
} from "@/lib/appwrite/config";
import {
  AuthError,
  createAdminAppwrite,
  requireAdmin,
} from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";

const adminPatchSchema = z.object({
  status: z
    .enum(["open", "waiting_on_staff", "waiting_on_user", "resolved", "closed"])
    .optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  assignedAdminId: z.string().max(64).nullable().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    let ticket: SupportTicketDoc;
    try {
      ticket = (await databases.getDocument(
        databaseId,
        collections.supportTickets,
        id
      )) as unknown as SupportTicketDoc;
    } catch {
      throw new AuthError("Support ticket not found", 404);
    }

    const [messagesRes, profileRes, podsRes, ledgerRes] = await Promise.all([
      databases.listDocuments(databaseId, collections.supportMessages, [
        Query.equal("ticket_id", ticket.$id),
        Query.orderAsc("$createdAt"),
        Query.limit(200),
      ]),
      databases
        .listDocuments(databaseId, collections.userProfiles, [
          Query.equal("user_id", ticket.user_id),
          Query.limit(1),
        ])
        .catch(() => ({ documents: [] })),
      databases
        .listDocuments(databaseId, collections.pods, [
          Query.equal("user_id", ticket.user_id),
          Query.orderDesc("$createdAt"),
          Query.limit(10),
        ])
        .catch(() => ({ documents: [] })),
      databases
        .listDocuments(databaseId, collections.creditLedger, [
          Query.equal("user_id", ticket.user_id),
          Query.orderDesc("$createdAt"),
          Query.limit(5),
        ])
        .catch(() => ({ documents: [] })),
    ]);

    if (ticket.unread_by_admin) {
      ticket = (await databases
        .updateDocument(databaseId, collections.supportTickets, ticket.$id, {
          unread_by_admin: false,
        })
        .catch(() => ticket)) as unknown as SupportTicketDoc;
    }

    const messages = messagesRes.documents as unknown as SupportMessageDoc[];
    const userProfile =
      (profileRes.documents[0] as unknown as UserProfileDoc | undefined) || null;
    const userPods = podsRes.documents as unknown as PodDoc[];
    const recentLedger = ledgerRes.documents as unknown as CreditLedgerDoc[];
    const relatedPod = ticket.related_pod_id
      ? userPods.find((p) => p.$id === ticket.related_pod_id) ||
        (await databases
          .getDocument(databaseId, collections.pods, ticket.related_pod_id)
          .then((d) => d as unknown as PodDoc)
          .catch(() => null))
      : null;

    return NextResponse.json({
      ticket,
      messages,
      customerContext: {
        profile: userProfile,
        relatedPod,
        recentPods: userPods.slice(0, 5),
        recentLedger,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    const body = adminPatchSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const patch: Record<string, unknown> = {};
    if (body.status !== undefined) patch.status = body.status;
    if (body.priority !== undefined) patch.priority = body.priority;
    if (body.assignedAdminId !== undefined) {
      patch.assigned_admin_id = body.assignedAdminId;
    }

    const updated = (await databases.updateDocument(
      databaseId,
      collections.supportTickets,
      id,
      patch
    )) as unknown as SupportTicketDoc;

    return NextResponse.json({ ticket: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
