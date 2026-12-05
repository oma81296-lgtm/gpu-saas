import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  CreditLedgerDoc,
  PodDoc,
  UserProfileDoc,
} from "@/lib/appwrite/config";
import { createAdminAppwrite } from "@/lib/appwrite/server";
import { sendOperatorAlert } from "@/lib/alerts";
import { formatMicroUsd, usdToMicroUsd } from "@/lib/brand";
import {
  buildCreemOrderReferenceId,
  getCreemCheckout,
  resolveAuthoritativeCreditPack,
  verifyCreemWebhookSignature,
} from "@/lib/creem";
import { applyLedgerTransaction } from "@/lib/ledger";
import { deleteLiumPod, isLiumConfigured, LiumApiError } from "@/lib/lium/client";

interface CreemWebhookPayload {
  id?: string;
  eventType?: string;
  event_type?: string;
  object?: {
    id?: string;
    refund_amount?: number;
    amount?: number;
    order?: { id?: string; amount?: number; product?: string };
    transaction?: { id?: string; order?: string; amount?: number; customer?: string };
    checkout?: { id?: string; metadata?: Record<string, string> };
    metadata?: Record<string, string>;
    product?: { id?: string; name?: string; price?: number };
    customer?: { id?: string; email?: string };
  };
}

async function resolveUserIdFallback(params: {
  metadataUserId?: string;
  orderId?: string;
  customerEmail?: string;
}): Promise<string | null> {
  if (params.metadataUserId) return params.metadataUserId;
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  // Fallback 1: look up original topup ledger entry by Creem order ID
  if (params.orderId) {
    try {
      const ledgerRes = await databases.listDocuments(
        databaseId,
        collections.creditLedger,
        [Query.equal("reference_id", buildCreemOrderReferenceId(params.orderId)), Query.limit(1)]
      );
      const doc = ledgerRes.documents[0] as unknown as CreditLedgerDoc | undefined;
      if (doc?.user_id) return doc.user_id;
    } catch {
      // continue to email fallback
    }
  }

  // Fallback 2: look up user profile by customer email
  if (params.customerEmail) {
    try {
      const profileRes = await databases.listDocuments(
        databaseId,
        collections.userProfiles,
        [Query.equal("email", params.customerEmail.trim().toLowerCase()), Query.limit(1)]
      );
      const profile = profileRes.documents[0] as unknown as UserProfileDoc | undefined;
      if (profile?.user_id) return profile.user_id;
    } catch {
      // ignore
    }
  }

  return null;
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
          console.error("[webhooks:creem:dispute-stop]", pod.lium_pod_id, err);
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

async function resolveUserLabel(userId: string, fallbackEmail?: string): Promise<string> {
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

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("creem-signature");

    if (!verifyCreemWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }

    const event = JSON.parse(rawBody) as CreemWebhookPayload;
    const eventType = event.eventType || event.event_type || "";
    const obj = event.object || {};
    const metadata = obj.metadata || obj.checkout?.metadata || {};

    // 1. Canonical fulfillment event: checkout.completed
    if (eventType === "checkout.completed") {
      let orderId = obj.order?.id?.trim();
      let productId = obj.product?.id || obj.order?.product;
      let resolvedMetadata = metadata;
      let customerEmail = obj.customer?.email;

      // If Creem omitted order.id in the webhook payload, fetch authoritative checkout
      // rather than falling back to checkout.id / event.id (which could diverge from verify).
      if (!orderId && obj.id) {
        const fetched = await getCreemCheckout(obj.id).catch(() => null);
        if (fetched) {
          orderId = fetched.order?.id?.trim();
          productId = productId || fetched.product?.id;
          resolvedMetadata = { ...fetched.metadata, ...resolvedMetadata };
          customerEmail = customerEmail || fetched.customer?.email;
        }
      }

      const userId = await resolveUserIdFallback({
        metadataUserId: resolvedMetadata.user_id,
        orderId,
        customerEmail,
      });

      let pack: ReturnType<typeof resolveAuthoritativeCreditPack> = null;
      let packError: string | null = null;
      try {
        pack = resolveAuthoritativeCreditPack({
          productId,
          packId: resolvedMetadata.pack_id,
        });
      } catch (err) {
        packError = err instanceof Error ? err.message : String(err);
      }

      if (!userId || !pack || !orderId) {
        void sendOperatorAlert({
          category: "revenue",
          severity: "critical",
          icon: "🚨",
          title: "Action Required: Unmatched Creem Checkout",
          subtitle: `checkout.completed (${obj.id || event.id || "unknown"})`,
          message:
            packError ||
            "Received checkout.completed webhook but could not resolve user_id, canonical order_id, or credit pack. Review in Creem dashboard and credit user manually if paid.",
          fields: {
            "Checkout ID": obj.id || "—",
            "Order ID": orderId || "Missing",
            "Product ID": productId || "—",
            "Pack ID": resolvedMetadata.pack_id || "—",
            Email: customerEmail || "—",
            "User ID": userId || "Unresolved",
          },
          fieldsFirst: true,
        }).catch(() => {});

        return NextResponse.json(
          { error: "Missing user_id, order_id, or valid credit pack" },
          { status: 400 }
        );
      }

      const result = await applyLedgerTransaction({
        userId,
        type: "topup",
        amountMicroUsd: pack.microUsd,
        referenceId: buildCreemOrderReferenceId(orderId),
        note: `Creem top-up (${pack.label})`,
      });

      if (!result.duplicate) {
        const userLabel = await resolveUserLabel(userId, customerEmail);
        const amountLabel = formatMicroUsd(pack.microUsd);
        void sendOperatorAlert({
          category: "revenue",
          severity: "info",
          icon: "💰",
          title: "Credit Top-Up Received",
          subtitle: `+${amountLabel} via Creem`,
          message: `${userLabel} topped up ${amountLabel} (${pack.label}).`,
          fields: {
            User: userLabel,
            Amount: `+${amountLabel}`,
            "New Balance": formatMicroUsd(result.balanceMicroUsd),
            Pack: pack.label,
            "Order ID": String(orderId),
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

    // 2. Refunds & Chargeback Disputes: reverse credits idempotently, stop pods on dispute & always alert operator
    if (eventType === "refund.created" || eventType === "dispute.created") {
      const isDispute = eventType === "dispute.created";
      const refId = obj.id || event.id || `evt_${Date.now()}`;
      const orderId = obj.order?.id || obj.transaction?.order;
      const userId = await resolveUserIdFallback({
        metadataUserId: metadata.user_id,
        orderId,
        customerEmail: obj.customer?.email,
      });

      const cents =
        obj.refund_amount ??
        obj.amount ??
        obj.order?.amount ??
        obj.transaction?.amount ??
        0;
      const pack = resolveAuthoritativeCreditPack({
        productId: obj.product?.id || obj.order?.product,
        packId: metadata.pack_id,
      });

      const debitMicroUsd =
        cents > 0 ? usdToMicroUsd(cents / 100) : pack?.microUsd ?? 0;

      if (userId && debitMicroUsd > 0) {
        const result = await applyLedgerTransaction({
          userId,
          type: "refund",
          amountMicroUsd: -debitMicroUsd,
          referenceId: `creem_${isDispute ? "dispute" : "refund"}_${refId}`,
          note: isDispute
            ? `Creem chargeback dispute (${refId})`
            : `Creem refund (${refId})`,
        });

        let stoppedPods = 0;
        if (isDispute) {
          stoppedPods = await terminateActivePodsForDispute(userId).catch(() => 0);
        }

        if (!result.duplicate) {
          const userLabel = await resolveUserLabel(userId, obj.customer?.email);
          const amountLabel = formatMicroUsd(debitMicroUsd);
          void sendOperatorAlert({
            category: "revenue",
            severity: isDispute ? "critical" : "warning",
            icon: isDispute ? "🚨" : "↩️",
            title: isDispute ? "Creem Dispute / Chargeback" : "Creem Refund Processed",
            subtitle: `-${amountLabel} debited`,
            message: `${userLabel} had ${amountLabel} reversed due to ${eventType}.${
              stoppedPods > 0 ? ` ${stoppedPods} active pod(s) were terminated.` : ""
            }`,
            fields: {
              User: userLabel,
              Reversed: `-${amountLabel}`,
              "New Balance": formatMicroUsd(result.balanceMicroUsd),
              Event: eventType,
              Reference: String(refId),
              ...(stoppedPods > 0 ? { "Pods Stopped": String(stoppedPods) } : {}),
            },
            fieldsFirst: true,
          }).catch(() => {});
        }
      } else {
        // Never silently drop a refund or chargeback when metadata/amount is incomplete
        void sendOperatorAlert({
          category: "revenue",
          severity: "critical",
          icon: "🚨",
          title: isDispute
            ? "Action Required: Unmatched Creem Dispute"
            : "Action Required: Unmatched Creem Refund",
          subtitle: `${eventType} (${refId})`,
          message: `Received ${eventType} but could not automatically resolve user or debit amount. Review in Creem dashboard and adjust ledger manually.`,
          fields: {
            Event: eventType,
            Reference: String(refId),
            "Order ID": orderId || "—",
            Email: obj.customer?.email || "—",
            "User ID": userId || "Unresolved",
          },
          fieldsFirst: true,
        }).catch(() => {});
      }

      return NextResponse.json({ received: true, handled: eventType });
    }

    return NextResponse.json({ received: true, ignored: eventType });
  } catch (err) {
    console.error("[webhooks:creem]", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
