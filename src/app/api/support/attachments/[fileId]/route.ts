import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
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
import { isImageMimeType, parseAttachments } from "@/lib/support";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  try {
    const ctx = await requireSessionAuth(req);
    const { fileId } = await context.params;
    const ticketId = req.nextUrl.searchParams.get("ticketId") || "";
    const download = req.nextUrl.searchParams.get("download") === "1";

    const { databases, storage } = createAdminAppwrite();
    const { databaseId, collections, buckets } = APPWRITE_CONFIG;

    // Non-admins must provide a ticketId they own that actually references this fileId
    if (ctx.profile.role !== "admin") {
      if (!ticketId) {
        throw new AuthError("ticketId is required", 400);
      }
      let ticket: SupportTicketDoc;
      try {
        ticket = (await databases.getDocument(
          databaseId,
          collections.supportTickets,
          ticketId
        )) as unknown as SupportTicketDoc;
      } catch {
        throw new AuthError("Ticket not found", 404);
      }
      if (ticket.user_id !== ctx.userId) {
        throw new AuthError("Forbidden", 403);
      }

      const msgRes = await databases.listDocuments(
        databaseId,
        collections.supportMessages,
        [Query.equal("ticket_id", ticket.$id), Query.limit(200)]
      );
      const messages = msgRes.documents as unknown as SupportMessageDoc[];
      const allowed = messages.some(
        (m) =>
          !m.is_internal_note &&
          parseAttachments(m.attachments_json).some((a) => a.fileId === fileId)
      );
      if (!allowed) {
        throw new AuthError("Attachment not found on this ticket", 404);
      }
    }

    const [meta, bytes] = await Promise.all([
      storage.getFile({
        bucketId: buckets.supportAttachments,
        fileId,
      }),
      storage.getFileView({
        bucketId: buckets.supportAttachments,
        fileId,
      }),
    ]);

    const mimeType = meta.mimeType || "application/octet-stream";
    const disposition =
      !download && isImageMimeType(mimeType) ? "inline" : "attachment";
    const safeFilename = (meta.name || "attachment").replace(/["\\\r\n]/g, "_");

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `${disposition}; filename="${safeFilename}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
