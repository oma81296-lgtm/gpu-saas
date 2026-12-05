import { NextRequest, NextResponse } from "next/server";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError, scrubUpstreamBranding } from "@/lib/api-error";
import { getPodEvents } from "@/lib/lium/client";

export interface PublicPodEvent {
  id: string;
  createdAt: string | null;
  eventType: string;
  subEventType: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string | null;
  detail: string | null;
  error: string | null;
}

const REASON_LABELS: Record<string, string> = {
  user_initiated: "Terminated by user",
  scheduled_termination: "Scheduled termination",
  insufficient_balance: "Stopped due to insufficient balance",
  executor_offline: "Host node went offline",
  executor_reclaimed: "Host node reclaimed",
  broken_by_provider: "Host hardware or provider fault",
  dispute_block: "Billing hold",
  reboot_failed: "Reboot failed",
  unknown: "Unknown reason",
};

function formatDetail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    const cleaned = scrubUpstreamBranding(raw);
    return cleaned || null;
  }
  if (typeof raw === "object") {
    try {
      const cleaned = scrubUpstreamBranding(JSON.stringify(raw));
      return cleaned && cleaned !== "{}" ? cleaned : null;
    } catch {
      return null;
    }
  }
  return String(raw);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;

    const { databases } = createAdminAppwrite();
    const pod = (await databases.getDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pods,
      id
    )) as unknown as PodDoc;

    if (pod.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    const rawEvents = await getPodEvents(pod.lium_pod_id);

    const events: PublicPodEvent[] = rawEvents.map((ev, idx) => {
      const rawReason = typeof ev.reason === "string" ? ev.reason : null;
      const mappedReason = rawReason
        ? REASON_LABELS[rawReason] || scrubUpstreamBranding(rawReason)
        : null;
      const cleanedError =
        typeof ev.error === "string" && ev.error.trim()
          ? scrubUpstreamBranding(ev.error)
          : null;

      return {
        id: ev.id || `evt-${idx}`,
        createdAt: typeof ev.created_at === "string" ? ev.created_at : null,
        eventType:
          typeof ev.event_type === "string" && ev.event_type
            ? scrubUpstreamBranding(ev.event_type)
            : "event",
        subEventType:
          typeof ev.sub_event_type === "string" && ev.sub_event_type
            ? scrubUpstreamBranding(ev.sub_event_type)
            : null,
        fromStatus: typeof ev.from_status === "string" ? ev.from_status : null,
        toStatus: typeof ev.to_status === "string" ? ev.to_status : null,
        reason: mappedReason,
        detail: formatDetail(ev.detail),
        error: cleanedError,
      };
    });

    return NextResponse.json({ events });
  } catch (err) {
    return handleApiError(err);
  }
}
