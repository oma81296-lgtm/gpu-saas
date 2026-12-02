import { NextRequest, NextResponse } from "next/server";
import { ID } from "node-appwrite";
import { z } from "zod";
import {
  APPWRITE_CONFIG,
  SupportMessageDoc,
  SupportTicketDoc,
} from "@/lib/appwrite/config";
import {
  AuthError,
  createAdminAppwrite,
  requireSessionAuth,
} from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { sendOperatorAlert } from "@/lib/alerts";
import { getCategoryLabel, MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/support";

const attachmentSchema = z.object({
  fileId: z.string().min(1).max(64),
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  sizeBytes: z.number().int().nonnegative(),
});

const createMessageSchema = z.object({
  body: z.string().trim().min(1, "Message cannot be empty").max(10000),
  attachments: z.array(attachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireSessionAuth(req);
    const { id } = await context.params;
    const payload = createMessageSchema.parse(await req.json());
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

    if (ticket.status === "closed" || ticket.status === "resolved") {
      throw new AuthError(
        `This ticket is ${ticket.status}. Reopen it to send new messages.`,
        400
      );
    }

    const attachments =
      payload.attachments && payload.attachments.length > 0
        ? payload.attachments
        : null;

    const message = (await databases.createDocument(
      databaseId,
      collections.supportMessages,
      ID.unique(),
      {
        ticket_id: ticket.$id,
        sender_id: ctx.userId,
        sender_name: ctx.name || ctx.email || "User",
        sender_role: "user",
        body: payload.body,
        is_internal_note: false,
        attachments_json: attachments ? JSON.stringify(attachments) : null,
      }
    )) as unknown as SupportMessageDoc;

    const now = new Date().toISOString();
    const preview = payload.body.replace(/\s+/g, " ").slice(0, 220);

    const updatedTicket = (await databases.updateDocument(
      databaseId,
      collections.supportTickets,
      ticket.$id,
      {
        status: "waiting_on_staff",
        last_message_at: now,
        last_message_preview: preview,
        unread_by_user: false,
        unread_by_admin: true,
      }
    )) as unknown as SupportTicketDoc;

    void sendOperatorAlert({
      category: "support",
      severity: ticket.priority === "urgent" ? "warning" : "info",
      icon: "💬",
      title: "Support Reply",
      subtitle: ticket.subject,
      message: payload.body.trim().slice(0, 1000),
      fields: {
        "Ticket ID": ticket.$id,
        User: ctx.email || ctx.userId,
        Category: getCategoryLabel(ticket.category),
        Priority: ticket.priority.toUpperCase(),
        ...(attachments ? { Attachments: attachments.length } : {}),
      },
      fieldsFirst: true,
    }).catch(() => {});

    return NextResponse.json(
      { ticket: updatedTicket, message },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
