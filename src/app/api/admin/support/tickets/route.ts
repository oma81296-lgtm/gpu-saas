import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, SupportTicketDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const status = req.nextUrl.searchParams.get("status") || "all";
    const priority = req.nextUrl.searchParams.get("priority") || "all";
    const search = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

    const queries = [Query.orderDesc("last_message_at"), Query.limit(100)];
    if (status && status !== "all" && status !== "active") {
      queries.push(Query.equal("status", status));
    }
    if (priority && priority !== "all") {
      queries.push(Query.equal("priority", priority));
    }

    const res = await databases.listDocuments(
      databaseId,
      collections.supportTickets,
      queries
    );

    let tickets = res.documents as unknown as SupportTicketDoc[];

    const unreadCount = tickets.filter((t) => t.unread_by_admin).length;
    const openCount = tickets.filter(
      (t) => t.status !== "resolved" && t.status !== "closed"
    ).length;

    if (status === "active") {
      tickets = tickets.filter(
        (t) => t.status !== "resolved" && t.status !== "closed"
      );
    }

    if (search) {
      tickets = tickets.filter(
        (t) =>
          t.subject.toLowerCase().includes(search) ||
          (t.user_email || "").toLowerCase().includes(search) ||
          (t.user_name || "").toLowerCase().includes(search) ||
          t.$id.toLowerCase().includes(search) ||
          (t.last_message_preview || "").toLowerCase().includes(search)
      );
    }

    return NextResponse.json({
      tickets,
      unreadCount,
      openCount,
      total: tickets.length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
