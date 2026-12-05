import { NextRequest, NextResponse } from "next/server";
import { ID, Query } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, PodDoc, SupportTicketDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireSessionAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { sendOperatorAlert } from "@/lib/alerts";
import { getCategoryLabel, MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/support";

const attachmentSchema = z.object({
  fileId: z.string().min(1).max(64),
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  sizeBytes: z.number().int().nonnegative(),
});

const createTicketSchema = z.object({
  subject: z.string().trim().min(3, "Subject must be at least 3 characters").max(200),
  category: z.enum([
    "pod_issue",
    "billing",
    "ssh_access",
    "account",
    "quota_increase",
    "feature_request",
    "other",
  ]),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  relatedPodId: z.string().trim().max(64).optional().nullable(),
  message: z.string().trim().min(5, "Please describe your issue (at least 5 characters)").max(10000),
  attachments: z.array(attachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireSessionAuth(req);
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const res = await databases.listDocuments(
      databaseId,
      collections.supportTickets,
      [
        Query.equal("user_id", ctx.userId),
        Query.orderDesc("last_message_at"),
        Query.limit(100),
      ]
    );

    const tickets = res.documents as unknown as SupportTicketDoc[];
    const unreadCount = tickets.filter((t) => t.unread_by_user).length;

    return NextResponse.json({ tickets, unreadCount });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSessionAuth(req);
    const body = createTicketSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    let verifiedPodId: string | null = null;
    let podSummary: string | null = null;

    if (body.relatedPodId) {
      try {
        const pod = (await databases.getDocument(
          databaseId,
          collections.pods,
          body.relatedPodId
        )) as unknown as PodDoc;
        if (pod.user_id === ctx.userId || ctx.profile.role === "admin") {
          verifiedPodId = pod.$id;
          podSummary = `${pod.name} (${pod.gpu_count}x ${pod.gpu_model}, ${pod.status})`;
        }
      } catch {
        // Ignore invalid pod ID rather than failing ticket creation
      }
    }

    const now = new Date().toISOString();
    const preview = body.message.replace(/\s+/g, " ").slice(0, 220);

    const ticket = (await databases.createDocument(
      databaseId,
      collections.supportTickets,
      ID.unique(),
      {
        user_id: ctx.userId,
        user_email: ctx.email || null,
        user_name: ctx.name || null,
        subject: body.subject,
        category: body.category,
        priority: body.priority,
        status: "waiting_on_staff",
        related_pod_id: verifiedPodId,
        assigned_admin_id: null,
        last_message_at: now,
        last_message_preview: preview,
        unread_by_user: false,
        unread_by_admin: true,
      }
    )) as unknown as SupportTicketDoc;

    const attachments = body.attachments && body.attachments.length > 0 ? body.attachments : null;

    const message = await databases.createDocument(
      databaseId,
      collections.supportMessages,
      ID.unique(),
      {
        ticket_id: ticket.$id,
        sender_id: ctx.userId,
        sender_name: ctx.name || ctx.email || "User",
        sender_role: "user",
        body: body.message,
        is_internal_note: false,
        attachments_json: attachments ? JSON.stringify(attachments) : null,
      }
    );

    // Notify operators via Discord / Telegram (fire-and-forget)
    const alertFields: Record<string, string | number> = {
      "Ticket ID": ticket.$id,
      User: ctx.email || ctx.userId,
      Category: getCategoryLabel(body.category),
      Priority: body.priority.toUpperCase(),
    };
    if (podSummary) alertFields.Pod = podSummary;
    if (attachments) alertFields.Attachments = attachments.length;

    void sendOperatorAlert({
      category: "support",
      severity:
        body.priority === "urgent"
          ? "critical"
          : body.priority === "high"
            ? "warning"
            : "info",
      icon: "🎫",
      title: "New Support Ticket",
      subtitle: body.subject,
      message: body.message.trim().slice(0, 1000),
      fields: alertFields,
      fieldsFirst: true,
    }).catch(() => {});

    return NextResponse.json({ ticket, message }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
