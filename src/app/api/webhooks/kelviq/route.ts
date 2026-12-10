import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  PodDoc,
  UserProfileDoc,
} from "@/lib/appwrite/config";
import { createAdminAppwrite } from "@/lib/appwrite/server";
import { sendOperatorAlert } from "@/lib/alerts";
import { formatMicroUsd, usdToMicroUsd } from "@/lib/brand";
import {
  buildKelviqCheckoutReferenceId,
  buildKelviqRefundReferenceId,
  resolveKelviqTopUp,
  verifyKelviqWebhookSignature,
} from "@/lib/kelviq";
import { applyLedgerTransaction } from "@/lib/ledger";
import { deleteLiumPod, isLiumConfigured, LiumApiError } from "@/lib/lium/client";

interface KelviqCustomerPayload {
  id?: string;
  name?: string | null;
  email?: string | null;
  customer_id?: string | null;
}

interface KelviqWebhookPayload {
  id?: string;
  type?: string;
  created_at?: string;
  test?: boolean;
  data?: {
    object?: {
      id?: string;
      object?: string;
      status?: string;
      checkout_type?: string;
      customer_id?: string | null;
      customer?: KelviqCustomerPayload | null;
      amount?: string | number | null;
      amount_units?: number | null;
      amount_total?: string | number | null;
      amount_total_units?: number | null;
      currency?: string | null;
      reason?: string | null;
      order_id?: string | null;
      metadata?: Record<string, string> | null;
    };
  };
}

async function resolveUserId(params: {
  metadataUserId?: string | null;
  externalCustomerId?: string | null;
  customerEmail?: string | null;
}): Promise<string | null> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  const candidateIds = [params.metadataUserId, params.externalCustomerId]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  for (const candidateId of candidateIds) {
    try {
      const profileRes = await databases.listDocuments(
        databaseId,
        collections.userProfiles,
        [Query.equal("user_id", candidateId), Query.limit(1)]
      );
      const profile = profileRes.documents[0] as unknown as UserProfileDoc | undefined;
      if (profile?.user_id) return profile.user_id;
    } catch {
      // continue to next lookup
    }
  }

  if (params.customerEmail) {
    try {
      const profileRes = await databases.listDocuments(
        databaseId,
        collections.userProfiles,
        [
          Query.equal("email", params.customerEmail.trim().toLowerCase()),
          Query.limit(1),
        ]
      );
      const profile = profileRes.documents[0] as unknown as UserProfileDoc | undefined;
      if (profile?.user_id) return profile.user_id;
    } catch {
      // ignore
    }
  }

  // If metadataUserId was explicitly supplied by our checkout creation, fall back to it
  if (params.metadataUserId && params.metadataUserId.trim()) {
    return params.metadataUserId.trim();
  }

  return null;
}

async function resolveUserLabel(
  userId: string,
  fallbackEmail?: string | null
): Promise<string> {
  if (fallbackEmail) return fallbackEmail;
  try {
    const { databases } = createAdminAppwrite();
    const profileRes = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.userProfiles,
      [Query.equal("user_id", userId), Query.limit(1)]
    );
    const profile = profileRes.documents[0] as unknown as UserProfileDoc | undefined;
    if (profile?.email) return profile.email;
  } catch {
    // fallback to userId
  }
  return userId;
}

async function terminateActivePodsForDispute(userId: string): Promise<number> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;
  const activeRes = await databases.listDocuments(databaseId, collections.pods, [
    Query.equal("user_id", userId),
    Query.equal("status", ["starting", "running"]),
    Query.limit(50),
  ]);
  const pods = activeRes.documents as unknown as PodDoc[];
  const nowIso = new Date().toISOString();
  let stopped = 0;

  for (const pod of pods) {
    if (isLiumConfigured()) {
      try {
        await deleteLiumPod(pod.lium_pod_id);
      } catch (err) {
        if (!(err instanceof LiumApiError && err.status === 404)) {
          console.error("[webhooks:kelviq:dispute-stop]", pod.lium_pod_id, err);
        }
      }
    }
    await databases.updateDocument(databaseId, collections.pods, pod.$id, {
      status: "stopped",
      stopped_at: nowIso,
      stop_reason: "out_of_credits",
    });
    stopped++;
  }

  return stopped;
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const valid = verifyKelviqWebhookSignature({
      rawBody,
      webhookId: req.headers.get("webhook-id"),
      webhookTimestamp: req.headers.get("webhook-timestamp"),
      webhookSignature: req.headers.get("webhook-signature"),
    });

    if (!valid) {
      return NextResponse.json(
        { error: "Invalid webhook signature" },
        { status: 401 }
      );
    }

    const event = JSON.parse(rawBody) as KelviqWebhookPayload;

    // Dashboard "Send test event" deliveries carry `"test": true`; acknowledge without side effects.
    if (event.test === true) {
      return NextResponse.json({
        received: true,
        test: true,
        type: event.type || "unknown",
      });
    }

    const eventType = event.type || "";
    const obj = event.data?.object || {};
    const metadata = obj.metadata || {};
    const customerEmail = obj.customer?.email || null;
    const externalCustomerId = obj.customer?.customer_id || null;

    // 1. Canonical fulfillment event: checkout.completed
    if (eventType === "checkout.completed") {
      const status = (obj.status || "").toLowerCase();
      if (status && status !== "success" && status !== "completed" && status !== "paid") {
        return NextResponse.json({ received: true, ignored: `status:${status}` });
      }

      const sessionId = (obj.id || event.id || "").trim();
      const userId = await resolveUserId({
        metadataUserId: metadata.user_id,
        externalCustomerId,
        customerEmail,
      });

      const topup = resolveKelviqTopUp({
        metadataAmountUsd: metadata.amount_usd,
        amountUnitsCents:
          typeof obj.amount_units === "number" ? obj.amount_units : undefined,
      });

      if (!userId || !topup || !sessionId) {
        void sendOperatorAlert({
          category: "revenue",
          severity: "critical",
          icon: "🚨",
          title: "Action Required: Unmatched Kelviq Checkout",
          subtitle: `checkout.completed (${sessionId || "unknown"})`,
          message:
            "Received Kelviq checkout.completed webhook but could not resolve user_id, session ID, or credit amount. Review in Kelviq dashboard and credit user manually if paid.",
          fields: {
            "Session ID": sessionId || "Missing",
            "Amount Units":
              obj.amount_units !== undefined && obj.amount_units !== null
                ? String(obj.amount_units)
                : "—",
            "Metadata USD": metadata.amount_usd || "—",
            Email: customerEmail || "—",
            "User ID": userId || "Unresolved",
          },
          fieldsFirst: true,
        }).catch(() => {});

        return NextResponse.json(
          { error: "Missing user_id, session_id, or valid credit top-up" },
          { status: 400 }
        );
      }

      const result = await applyLedgerTransaction({
        userId,
        type: "topup",
        amountMicroUsd: topup.amountMicroUsd,
        referenceId: buildKelviqCheckoutReferenceId(sessionId),
        note: `Kelviq top-up (${topup.label})`,
      });

      if (!result.duplicate) {
        const userLabel = await resolveUserLabel(userId, customerEmail);
        const amountLabel = formatMicroUsd(topup.amountMicroUsd);
        void sendOperatorAlert({
          category: "revenue",
          severity: "info",
          icon: "💰",
          title: "Credit Top-Up Received",
          subtitle: `+${amountLabel} via Kelviq`,
          message: `${userLabel} topped up ${amountLabel}.`,
          fields: {
            User: userLabel,
            Amount: `+${amountLabel}`,
            "New Balance": formatMicroUsd(result.balanceMicroUsd),
            "Session ID": sessionId,
          },
          fieldsFirst: true,
        }).catch(() => {});
      }

      return NextResponse.json({
        received: true,
        duplicate: result.duplicate,
        balanceMicroUsd: result.balanceMicroUsd,
      });
    }

    // 2. Refunds: debit wallet once refund succeeds (or immediately if marked fraudulent)
    if (eventType === "refund.created" || eventType === "refund.updated") {
      const refundStatus = (obj.status || "").toUpperCase();
      const refundReason = (obj.reason || "").toUpperCase();
      const isFraudulent =
        refundReason.includes("FRAUD") || refundReason.includes("DISPUTE");

      if (refundStatus !== "SUCCEEDED" && !isFraudulent) {
        return NextResponse.json({
          received: true,
          ignored: `${eventType}:${refundStatus || "PENDING"}`,
        });
      }

      const refundId = (obj.id || event.id || `evt_${Date.now()}`).trim();
      const userId = await resolveUserId({
        metadataUserId: metadata.user_id,
        externalCustomerId,
        customerEmail,
      });

      const cents =
        typeof obj.amount_units === "number" && obj.amount_units > 0
          ? obj.amount_units
          : obj.amount
            ? Math.round(Number(obj.amount) * 100)
            : 0;
      const debitMicroUsd = cents > 0 ? usdToMicroUsd(cents / 100) : 0;

      if (userId && debitMicroUsd > 0) {
        const result = await applyLedgerTransaction({
          userId,
          type: "refund",
          amountMicroUsd: -debitMicroUsd,
          referenceId: buildKelviqRefundReferenceId(refundId),
          note: isFraudulent
            ? `Kelviq fraud/dispute refund (${refundId})`
            : `Kelviq refund (${refundId})`,
        });

        let stoppedPods = 0;
        if (isFraudulent) {
          stoppedPods = await terminateActivePodsForDispute(userId).catch(() => 0);
        }

        if (!result.duplicate) {
          const userLabel = await resolveUserLabel(userId, customerEmail);
          const amountLabel = formatMicroUsd(debitMicroUsd);
          void sendOperatorAlert({
            category: "revenue",
            severity: isFraudulent ? "critical" : "warning",
            icon: isFraudulent ? "🚨" : "↩️",
            title: isFraudulent
              ? "Kelviq Fraud / Dispute Refund"
              : "Kelviq Refund Processed",
            subtitle: `-${amountLabel} debited`,
            message: `${userLabel} had ${amountLabel} reversed due to ${eventType}.${
              stoppedPods > 0 ? ` ${stoppedPods} active pod(s) were terminated.` : ""
            }`,
            fields: {
              User: userLabel,
              Reversed: `-${amountLabel}`,
              "New Balance": formatMicroUsd(result.balanceMicroUsd),
              Event: eventType,
              "Refund ID": refundId,
              ...(obj.order_id ? { "Order ID": obj.order_id } : {}),
              ...(stoppedPods > 0 ? { "Pods Stopped": String(stoppedPods) } : {}),
            },
            fieldsFirst: true,
          }).catch(() => {});
        }
      } else {
        void sendOperatorAlert({
          category: "revenue",
          severity: "critical",
          icon: "🚨",
          title: "Action Required: Unmatched Kelviq Refund",
          subtitle: `${eventType} (${refundId})`,
          message:
            "Received Kelviq refund webhook but could not automatically resolve user or debit amount. Review in Kelviq dashboard and adjust ledger manually.",
          fields: {
            Event: eventType,
            "Refund ID": refundId,
            "Order ID": obj.order_id || "—",
            Email: customerEmail || "—",
            "User ID": userId || "Unresolved",
          },
          fieldsFirst: true,
        }).catch(() => {});
      }

      return NextResponse.json({ received: true, handled: eventType });
    }

    return NextResponse.json({ received: true, ignored: eventType });
  } catch (err) {
    console.error("[webhooks:kelviq]", err);
    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 }
    );
  }
}
