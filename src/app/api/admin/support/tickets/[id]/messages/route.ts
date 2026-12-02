import { NextRequest, NextResponse } from "next/server";
import { ID, Permission, Role } from "node-appwrite";
import { z } from "zod";
import {
  APPWRITE_CONFIG,
  SupportMessageDoc,
  SupportTicketDoc,
} from "@/lib/appwrite/config";
import {
  AuthError,
  createAdminAppwrite,
  requireAdmin,
} from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/support";

const attachmentSchema = z.object({
  fileId: z.string().min(1).max(64),
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  sizeBytes: z.number().int().nonnegative(),
});

const adminMessageSchema = z.object({
  body: z.string().trim().min(1, "Message cannot be empty").max(10000),
  isInternalNote: z.boolean().default(false),
  markResolved: z.boolean().default(false),
  attachments: z.array(attachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAdmin(req);
    const { id } = await context.params;
    const payload = adminMessageSchema.parse(await req.json());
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

    if (ticket.status === "closed" || ticket.status === "resolved") {
      throw new AuthError(
        `This ticket is ${ticket.status}. Reopen it before posting new messages.`,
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
        sender_name: ctx.name || ctx.email || "Support Team",
        sender_role: "admin",
        body: payload.body,
        is_internal_note: payload.isInternalNote,
        attachments_json: attachments ? JSON.stringify(attachments) : null,
      }
    )) as unknown as SupportMessageDoc;

    let updatedTicket = ticket;
    if (!payload.isInternalNote) {
      const now = new Date().toISOString();
      const preview = payload.body.replace(/\s+/g, " ").slice(0, 220);
      updatedTicket = (await databases.updateDocument(
        databaseId,
        collections.supportTickets,
        ticket.$id,
        {
          status: payload.markResolved ? "resolved" : "waiting_on_user",
          assigned_admin_id: ticket.assigned_admin_id || ctx.userId,
          last_message_at: now,
          last_message_preview: preview,
          unread_by_user: true,
          unread_by_admin: false,
        }
      )) as unknown as SupportTicketDoc;

      // Persist a targeted in-app notification for the ticket owner (7-day expiry).
      // Document-level read permission lets Appwrite Realtime push it directly to the user's browser.
      const expiresAt = new Date(
        Date.now() + 7 * 24 * 60 * 60 * 1000
      ).toISOString();
      const notifTitle = `Support replied: ${ticket.subject}`.slice(0, 120);
      const notifMessage = preview.slice(0, 240);
      await databases
        .createDocument(
          databaseId,
          collections.notifications,
          ID.unique(),
          {
            title: notifTitle,
            message: notifMessage,
            severity: "success",
            target_user_id: ticket.user_id,
            action_label: "View Ticket",
            action_url: `/support?ticket=${encodeURIComponent(ticket.$id)}`,
            active: true,
            dismissible: true,
            expires_at: expiresAt,
            created_by: ctx.userId,
          },
          [Permission.read(Role.user(ticket.user_id))]
        )
        .catch(() => null);
    }

    return NextResponse.json(
      { ticket: updatedTicket, message },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
