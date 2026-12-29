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
  buildWhopDisputeReferenceId,
  buildWhopPaymentReferenceId,
  buildWhopRefundReferenceId,
  deleteWhopCheckoutConfiguration,
  extractWhopMoneyUsd,
  resolveWhopTopUp,
  verifyWhopWebhookSignature,
  type WhopMoneyAmount,
} from "@/lib/whop";
import { applyLedgerTransaction } from "@/lib/ledger";
import { checkRateLimit } from "@/lib/rate-limit";
import { deleteLiumPod, isLiumConfigured, LiumApiError } from "@/lib/lium/client";

const HIGH_RISK_SCORE_THRESHOLD = 85;
const MAX_FAILURES_PER_CHECKOUT_CONFIG = 3;

interface WhopWebhookPayload {
  id?: string;
  type?: string;
  data?: {
    id?: string;
    status?: string | null;
    substatus?: string | null;
    checkout_configuration_id?: string | null;
    risk_score?: number | null;
    failure_message?: string | null;
    customer_email?: string | null;
    payment_id?: string | null;
    payment?: {
      id?: string | null;
      metadata?: Record<string, string> | null;
      member?: { email?: string | null } | null;
      user?: { email?: string | null } | null;
    } | null;
    metadata?: Record<string, string> | null;
    subtotal?: WhopMoneyAmount | number | string | null;
    total?: WhopMoneyAmount | number | string | null;
    usd_total?: WhopMoneyAmount | number | string | null;
    amount?: WhopMoneyAmount | number | string | null;
    refunded_amount?: WhopMoneyAmount | number | string | null;
    member?: { id?: string | null; email?: string | null } | null;
    user?: { id?: string | null; email?: string | null } | null;
    email?: string | null;
  };
}

async function resolveUserId(params: {
  metadataUserId?: string | null;
  customerEmail?: string | null;
}): Promise<string | null> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  if (params.metadataUserId && params.metadataUserId.trim()) {
    const cleanId = params.metadataUserId.trim();
    try {
      const profileRes = await databases.listDocuments(
        databaseId,
        collections.userProfiles,
        [Query.equal("user_id", cleanId), Query.limit(1)]
      );
      const profile = profileRes.documents[0] as unknown as
        | UserProfileDoc
        | undefined;
      if (profile?.user_id) return profile.user_id;
    } catch {
      // continue
    }
    return cleanId;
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
      const profile = profileRes.documents[0] as unknown as
        | UserProfileDoc
        | undefined;
      if (profile?.user_id) return profile.user_id;
    } catch {
      // ignore
    }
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
    const profile = profileRes.documents[0] as unknown as
      | UserProfileDoc
      | undefined;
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
          console.error("[webhooks:whop:dispute-stop]", pod.lium_pod_id, err);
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
    const valid = verifyWhopWebhookSignature({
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

    const event = JSON.parse(rawBody) as WhopWebhookPayload;
    const eventType = event.type || "";
    const obj = event.data || {};
    const metadata = obj.metadata || obj.payment?.metadata || {};
    const customerEmail =
      obj.customer_email ||
      obj.member?.email ||
      obj.user?.email ||
      obj.email ||
      metadata.email ||
      obj.payment?.member?.email ||
      obj.payment?.user?.email ||
      null;

    // 1. Canonical fulfillment event: payment.succeeded
    if (eventType === "payment.succeeded") {
      const paymentId = (obj.id || event.id || "").trim();
      const userId = await resolveUserId({
        metadataUserId: metadata.user_id,
        customerEmail,
      });

      const topup = resolveWhopTopUp({
        metadataAmountUsd: metadata.amount_usd,
        subtotalUsd: extractWhopMoneyUsd(obj.subtotal),
        totalUsd:
          extractWhopMoneyUsd(obj.usd_total) ?? extractWhopMoneyUsd(obj.total),
      });

      if (!userId || !topup || !paymentId) {
        void sendOperatorAlert({
          category: "revenue",
          severity: "critical",
          icon: "🚨",
          title: "Action Required: Unmatched Whop Payment",
          subtitle: `payment.succeeded (${paymentId || "unknown"})`,
          message:
            "Received Whop payment.succeeded webhook but could not resolve user_id, payment ID, or credit amount. Review in Whop dashboard and credit user manually if paid.",
          fields: {
            "Payment ID": paymentId || "Missing",
            "Checkout Config": obj.checkout_configuration_id || "—",
            "Metadata USD": metadata.amount_usd || "—",
            Email: customerEmail || "—",
            "User ID": userId || "Unresolved",
          },
          fieldsFirst: true,
        }).catch(() => {});

        return NextResponse.json(
          { error: "Missing user_id, payment_id, or valid credit top-up" },
          { status: 400 }
        );
      }

      const result = await applyLedgerTransaction({
        userId,
        type: "topup",
        amountMicroUsd: topup.amountMicroUsd,
        referenceId: buildWhopPaymentReferenceId(paymentId),
        note: `Whop top-up (${topup.label})`,
      });

      if (!result.duplicate) {
        const userLabel = await resolveUserLabel(userId, metadata.email || customerEmail);
        const amountLabel = formatMicroUsd(topup.amountMicroUsd);
        const accountEmail = (metadata.email || "").trim().toLowerCase();
        const payerEmail = (
          obj.customer_email ||
          obj.member?.email ||
          obj.user?.email ||
          obj.email ||
          ""
        )
          .trim()
          .toLowerCase();
        const emailMismatch =
          Boolean(accountEmail && payerEmail && accountEmail !== payerEmail);

        void sendOperatorAlert({
          category: "revenue",
          severity: emailMismatch ? "warning" : "info",
          icon: emailMismatch ? "⚠️" : "💰",
          title: emailMismatch
            ? "Credit Top-Up Received (Different Payer Email)"
            : "Credit Top-Up Received",
          subtitle: `+${amountLabel} via Whop`,
          message: emailMismatch
            ? `${userLabel} topped up ${amountLabel}, paid with a different checkout email (${payerEmail}). Credits were applied normally.`
            : `${userLabel} topped up ${amountLabel}.`,
          fields: {
            User: userLabel,
            ...(emailMismatch ? { "Payer Email": payerEmail } : {}),
            Amount: `+${amountLabel}`,
            "New Balance": formatMicroUsd(result.balanceMicroUsd),
            "Payment ID": paymentId,
          },
          fieldsFirst: true,
        }).catch(() => {});
      }

      // Immediately retire the checkout URL after a successful payment so it
      // cannot be reused.
      if (obj.checkout_configuration_id) {
        void deleteWhopCheckoutConfiguration(obj.checkout_configuration_id);
      }

      return NextResponse.json({
        received: true,
        duplicate: result.duplicate,
        balanceMicroUsd: result.balanceMicroUsd,
      });
    }

    // 1b. Failed / Blocked payments — auto-revoke compromised checkout links
    // when Whop flags high-risk fraud or a single link hits repeated failures.
    // Normal users who mistype a card or get a single soft bank decline are NOT
    // interrupted and can retry up to 2 times on the same checkout page.
    if (eventType === "payment.failed" || eventType === "payment.blocked") {
      const checkoutConfigId = (obj.checkout_configuration_id || "").trim();
      const substatus = (obj.substatus || "").toLowerCase();
      const riskScore =
        typeof obj.risk_score === "number" ? obj.risk_score : null;
      const isHighRiskFraud =
        eventType === "payment.blocked" ||
        substatus === "blocked" ||
        (riskScore !== null && riskScore >= HIGH_RISK_SCORE_THRESHOLD);

      let repeatedFailures = false;
      if (checkoutConfigId && !isHighRiskFraud) {
        const failBucket = checkRateLimit({
          bucket: "whop:checkout-failures",
          key: checkoutConfigId,
          limit: MAX_FAILURES_PER_CHECKOUT_CONFIG - 1,
          windowMs: 60 * 60_000,
        });
        repeatedFailures = !failBucket.allowed;
      }

      if (checkoutConfigId && (isHighRiskFraud || repeatedFailures)) {
        const deleted = await deleteWhopCheckoutConfiguration(checkoutConfigId);
        const accountEmail = metadata.email || metadata.user_id || "Unknown";
        const reason = isHighRiskFraud
          ? `High-risk fraud (${substatus || eventType}${riskScore !== null ? `, risk_score=${riskScore}` : ""})`
          : `${MAX_FAILURES_PER_CHECKOUT_CONFIG}+ failed attempts on the same checkout link`;

        void sendOperatorAlert({
          category: "revenue",
          severity: "warning",
          icon: "🛡️",
          title: "Whop Checkout Link Auto-Revoked",
          subtitle: deleted ? "Link deleted" : "Revoke attempted",
          message: `Automatically revoked Whop checkout link ${checkoutConfigId} to stop potential card testing.`,
          fields: {
            "Account": accountEmail,
            "Payer Email": customerEmail || "—",
            "Checkout Config": checkoutConfigId,
            "Payment ID": obj.id || "—",
            "Reason": reason,
            "Failure": obj.failure_message || "—",
          },
          fieldsFirst: true,
        }).catch(() => {});

        return NextResponse.json({
          received: true,
          revokedCheckoutConfig: deleted,
          checkoutConfigId,
        });
      }

      return NextResponse.json({
        received: true,
        ignored: `${eventType}:${substatus || "normal"}`,
      });
    }

    // 2. Refunds & Chargeback Disputes
    if (
      eventType === "refund.created" ||
      eventType === "refund.updated" ||
      eventType === "dispute.created"
    ) {
      const isDispute = eventType === "dispute.created";
      const status = (obj.status || "").toLowerCase();
      if (!isDispute && status && status !== "succeeded" && status !== "completed") {
        return NextResponse.json({
          received: true,
          ignored: `${eventType}:${status}`,
        });
      }

      const refId = (obj.id || event.id || `evt_${Date.now()}`).trim();
      const userId = await resolveUserId({
        metadataUserId: metadata.user_id,
        customerEmail,
      });

      const refundUsd =
        extractWhopMoneyUsd(obj.amount) ??
        extractWhopMoneyUsd(obj.refunded_amount) ??
        extractWhopMoneyUsd(obj.usd_total) ??
        extractWhopMoneyUsd(obj.total) ??
        (metadata.amount_usd ? Number.parseFloat(metadata.amount_usd) : null);

      const debitMicroUsd =
        refundUsd && Number.isFinite(refundUsd) && refundUsd > 0
          ? usdToMicroUsd(refundUsd)
          : 0;

      if (userId && debitMicroUsd > 0) {
        const result = await applyLedgerTransaction({
          userId,
          type: "refund",
          amountMicroUsd: -debitMicroUsd,
          referenceId: isDispute
            ? buildWhopDisputeReferenceId(refId)
            : buildWhopRefundReferenceId(refId),
          note: isDispute
            ? `Whop chargeback dispute (${refId})`
            : `Whop refund (${refId})`,
        });

        let stoppedPods = 0;
        if (isDispute) {
          stoppedPods = await terminateActivePodsForDispute(userId).catch(() => 0);
        }

        if (!result.duplicate) {
          const userLabel = await resolveUserLabel(userId, customerEmail);
          const amountLabel = formatMicroUsd(debitMicroUsd);
          void sendOperatorAlert({
            category: "revenue",
            severity: isDispute ? "critical" : "warning",
            icon: isDispute ? "🚨" : "↩️",
            title: isDispute
              ? "Whop Dispute / Chargeback"
              : "Whop Refund Processed",
            subtitle: `-${amountLabel} debited`,
            message: `${userLabel} had ${amountLabel} reversed due to ${eventType}.${
              stoppedPods > 0 ? ` ${stoppedPods} active pod(s) were terminated.` : ""
            }`,
            fields: {
              User: userLabel,
              Reversed: `-${amountLabel}`,
              "New Balance": formatMicroUsd(result.balanceMicroUsd),
              Event: eventType,
              Reference: refId,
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
          title: isDispute
            ? "Action Required: Unmatched Whop Dispute"
            : "Action Required: Unmatched Whop Refund",
          subtitle: `${eventType} (${refId})`,
          message: `Received ${eventType} but could not automatically resolve user or debit amount. Review in Whop dashboard and adjust ledger manually.`,
          fields: {
            Event: eventType,
            Reference: refId,
            "Payment ID": obj.payment_id || obj.payment?.id || "—",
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
    console.error("[webhooks:whop]", err);
    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 }
    );
  }
}
