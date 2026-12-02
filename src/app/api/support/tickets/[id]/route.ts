import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { z } from "zod";
import {
  APPWRITE_CONFIG,
  PodDoc,
  SupportMessageDoc,
  SupportTicketDoc,
} from "@/lib/appwrite/config";
import {
  AuthError,
  createAdminAppwrite,
  requireSessionAuth,
} from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";

const patchTicketSchema = z.object({
  status: z.enum(["closed", "waiting_on_staff"]),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireSessionAuth(req);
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

    if (ticket.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    const [messagesRes, relatedPod] = await Promise.all([
      databases.listDocuments(databaseId, collections.supportMessages, [
        Query.equal("ticket_id", ticket.$id),
        Query.orderAsc("$createdAt"),
        Query.limit(200),
      ]),
      ticket.related_pod_id
        ? databases
            .getDocument(databaseId, collections.pods, ticket.related_pod_id)
            .then((d) => d as unknown as PodDoc)
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const allMessages = messagesRes.documents as unknown as SupportMessageDoc[];
    // Never expose internal admin notes on the user-facing endpoint
    const messages = allMessages.filter((m) => !m.is_internal_note);

    // Clear unread_by_user when the ticket owner opens the thread
    if (ticket.user_id === ctx.userId && ticket.unread_by_user) {
      ticket = (await databases
        .updateDocument(databaseId, collections.supportTickets, ticket.$id, {
          unread_by_user: false,
        })
        .catch(() => ticket)) as unknown as SupportTicketDoc;
    }

    return NextResponse.json({
      ticket,
      messages,
      relatedPod: relatedPod
        ? {
            $id: relatedPod.$id,
            name: relatedPod.name,
            gpu_model: relatedPod.gpu_model,
            gpu_count: relatedPod.gpu_count,
            status: relatedPod.status,
          }
        : null,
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
    const ctx = await requireSessionAuth(req);
    const { id } = await context.params;
    const body = patchTicketSchema.parse(await req.json());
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

    if (ticket.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    const updated = (await databases.updateDocument(
      databaseId,
      collections.supportTickets,
      ticket.$id,
      {
        status: body.status,
        unread_by_user: false,
        ...(body.status === "waiting_on_staff" ? { unread_by_admin: true } : {}),
      }
    )) as unknown as SupportTicketDoc;

    return NextResponse.json({ ticket: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
