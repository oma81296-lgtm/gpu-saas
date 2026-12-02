import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, UserProfileDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite } from "@/lib/appwrite/server";
import { sendOperatorAlert } from "@/lib/alerts";
import { formatMicroUsd, usdToMicroUsd } from "@/lib/brand";
import {
  resolveAuthoritativeCreditPack,
  verifyCreemWebhookSignature,
} from "@/lib/creem";
import { applyLedgerTransaction } from "@/lib/ledger";

interface CreemWebhookPayload {
  id?: string;
  eventType?: string;
  event_type?: string;
  object?: {
    id?: string;
    refund_amount?: number;
    amount?: number;
    order?: { id?: string; amount?: number; product?: string };
    checkout?: { id?: string; metadata?: Record<string, string> };
    metadata?: Record<string, string>;
    product?: { id?: string; name?: string; price?: number };
    customer?: { id?: string; email?: string };
  };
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
      const userId = metadata.user_id;
      const productId = obj.product?.id || obj.order?.product;
      const pack = resolveAuthoritativeCreditPack({
        productId,
        packId: metadata.pack_id,
      });
      const orderId = obj.order?.id || obj.id || event.id;

      if (!userId || !pack || !orderId) {
        return NextResponse.json(
          { error: "Missing user_id, order_id, or valid credit pack" },
          { status: 400 }
        );
      }

      const result = await applyLedgerTransaction({
        userId,
        type: "topup",
        amountMicroUsd: pack.microUsd,
        referenceId: `creem_order_${orderId}`,
        note: `Creem top-up (${pack.label})`,
      });

      if (!result.duplicate) {
        const userLabel = await resolveUserLabel(userId, obj.customer?.email);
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

    // 2. Refunds & Chargeback Disputes: reverse credits idempotently & alert operator
    if (eventType === "refund.created" || eventType === "dispute.created") {
      const userId = metadata.user_id;
      const refId = obj.id || event.id;
      const cents = obj.refund_amount ?? obj.amount ?? obj.order?.amount ?? 0;
      const pack = resolveAuthoritativeCreditPack({
        productId: obj.product?.id || obj.order?.product,
        packId: metadata.pack_id,
      });

      const debitMicroUsd =
        cents > 0 ? usdToMicroUsd(cents / 100) : pack?.microUsd ?? 0;

      if (userId && refId && debitMicroUsd > 0) {
        const isDispute = eventType === "dispute.created";
        const result = await applyLedgerTransaction({
          userId,
          type: "refund",
          amountMicroUsd: -debitMicroUsd,
          referenceId: `creem_${isDispute ? "dispute" : "refund"}_${refId}`,
          note: isDispute
            ? `Creem chargeback dispute (${refId})`
            : `Creem refund (${refId})`,
        });

        if (!result.duplicate) {
          const userLabel = await resolveUserLabel(userId, obj.customer?.email);
          const amountLabel = formatMicroUsd(debitMicroUsd);
          void sendOperatorAlert({
            category: "revenue",
            severity: isDispute ? "critical" : "warning",
            icon: isDispute ? "🚨" : "↩️",
            title: isDispute ? "Creem Dispute / Chargeback" : "Creem Refund Processed",
            subtitle: `-${amountLabel} debited`,
            message: `${userLabel} had ${amountLabel} reversed due to ${eventType}.`,
            fields: {
              User: userLabel,
              Reversed: `-${amountLabel}`,
              "New Balance": formatMicroUsd(result.balanceMicroUsd),
              Event: eventType,
              Reference: String(refId),
            },
            fieldsFirst: true,
          }).catch(() => {});
        }
      }

      return NextResponse.json({ received: true, handled: eventType });
    }

    return NextResponse.json({ received: true, ignored: eventType });
  } catch (err) {
    console.error("[webhooks:creem]", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
