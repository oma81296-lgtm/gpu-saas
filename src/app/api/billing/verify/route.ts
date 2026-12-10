import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, CreditLedgerDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { sendOperatorAlert } from "@/lib/alerts";
import { formatMicroUsd } from "@/lib/brand";
import {
  buildKelviqCheckoutReferenceId,
  getKelviqCheckoutSession,
  resolveKelviqTopUp,
} from "@/lib/kelviq";
import { applyLedgerTransaction } from "@/lib/ledger";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const verifySchema = z.object({
  checkoutId: z.string().min(4).max(128),
});

/**
 * Authoritative server-side verification for completed Kelviq hosted checkouts.
 * First checks if the `checkout.completed` webhook has already credited this session;
 * otherwise queries Kelviq's API directly (`GET /api/v1/checkout/sessions/{id}/`),
 * verifies account ownership and order status, and idempotently credits the wallet
 * using the canonical `kelviq_checkout_<sessionId>` key.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);

    const rl = checkRateLimit({
      bucket: "billing:verify",
      key: ctx.userId,
      limit: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return createRateLimitResponse(
        rl,
        "Too many payment verification requests. Please wait a moment and try again."
      );
    }

    const body = verifySchema.parse(await req.json());
    const referenceId = buildKelviqCheckoutReferenceId(body.checkoutId);

    const { databases } = createAdminAppwrite();
    const ledgerRes = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.creditLedger,
      [
        Query.equal("user_id", ctx.userId),
        Query.equal("reference_id", referenceId),
        Query.limit(1),
      ]
    );
    const existingEntry = ledgerRes.documents[0] as unknown as
      | CreditLedgerDoc
      | undefined;
    if (existingEntry) {
      return NextResponse.json({
        status: "completed",
        credited: true,
        duplicate: true,
        addedMicroUsd: existingEntry.amount_micro_usd,
        balanceMicroUsd: ctx.profile.balance_micro_usd,
      });
    }

    const session = await getKelviqCheckoutSession(body.checkoutId);
    if (!session) {
      return NextResponse.json(
        {
          status: "pending",
          credited: false,
          balanceMicroUsd: ctx.profile.balance_micro_usd,
        },
        { status: 202 }
      );
    }

    const ownerId =
      session.metadata?.user_id?.trim() ||
      session.customer?.customerId?.trim() ||
      "";
    if (ownerId !== ctx.userId) {
      return NextResponse.json(
        { error: "Checkout session does not belong to this account" },
        { status: 403 }
      );
    }

    const sessionStatus = (session.status || "").toLowerCase();
    const orderStatus = (session.order?.status || "").toUpperCase();
    if (
      orderStatus === "REFUNDED" ||
      orderStatus === "PARTIAL_REFUND" ||
      orderStatus === "CANCELED" ||
      orderStatus === "CANCELLED"
    ) {
      return NextResponse.json(
        {
          error: `Checkout order is ${orderStatus.toLowerCase()} and cannot be credited`,
        },
        { status: 400 }
      );
    }

    const isCompleted =
      sessionStatus === "success" || orderStatus === "COMPLETE";
    if (!isCompleted) {
      return NextResponse.json(
        {
          status: sessionStatus || "pending",
          credited: false,
          balanceMicroUsd: ctx.profile.balance_micro_usd,
        },
        { status: 202 }
      );
    }

    const subtotalUsd = session.order?.amountSubtotal
      ? Number.parseFloat(session.order.amountSubtotal)
      : session.data?.customAmount ?? undefined;
    const subtotalCents =
      typeof subtotalUsd === "number" &&
      Number.isFinite(subtotalUsd) &&
      subtotalUsd > 0
        ? Math.round(subtotalUsd * 100)
        : undefined;

    const topup = resolveKelviqTopUp({
      metadataAmountUsd: session.metadata?.amount_usd,
      amountUnitsCents: subtotalCents,
    });

    if (!topup) {
      return NextResponse.json(
        { error: "Unrecognized credit top-up on Kelviq checkout session" },
        { status: 400 }
      );
    }

    const result = await applyLedgerTransaction({
      userId: ctx.userId,
      type: "topup",
      amountMicroUsd: topup.amountMicroUsd,
      referenceId,
      note: `Kelviq top-up (${topup.label})`,
    });

    if (!result.duplicate) {
      const amountLabel = formatMicroUsd(topup.amountMicroUsd);
      void sendOperatorAlert({
        category: "revenue",
        severity: "info",
        icon: "💰",
        title: "Credit Top-Up Received",
        subtitle: `+${amountLabel} via Kelviq`,
        message: `${ctx.email} topped up ${amountLabel}.`,
        fields: {
          User: ctx.email,
          Amount: `+${amountLabel}`,
          "New Balance": formatMicroUsd(result.balanceMicroUsd),
          "Session ID": body.checkoutId,
          ...(session.order?.id ? { "Order ID": session.order.id } : {}),
        },
        fieldsFirst: true,
      }).catch(() => {});
    }

    return NextResponse.json({
      status: "completed",
      credited: true,
      duplicate: result.duplicate,
      addedMicroUsd: topup.amountMicroUsd,
      amountUsd: topup.amountUsd,
      orderId: session.order?.id || undefined,
      balanceMicroUsd: result.balanceMicroUsd,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
