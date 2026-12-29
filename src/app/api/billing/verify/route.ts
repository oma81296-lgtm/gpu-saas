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
import {
  buildWhopPaymentReferenceId,
  deleteWhopCheckoutConfiguration,
  extractWhopMoneyUsd,
  findWhopPaymentByCheckoutConfigId,
  getWhopPayment,
  resolveWhopTopUp,
} from "@/lib/whop";
import { applyLedgerTransaction } from "@/lib/ledger";
import { getActivePaymentProvider } from "@/lib/payment-provider";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const verifySchema = z.object({
  checkoutId: z.string().min(4).max(128),
  provider: z.enum(["kelviq", "whop"]).optional(),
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
    const provider =
      body.provider ||
      (body.checkoutId.startsWith("ch_") || body.checkoutId.startsWith("pay_")
        ? "whop"
        : body.checkoutId.startsWith("cs_")
          ? "kelviq"
          : getActivePaymentProvider());

    const { databases } = createAdminAppwrite();

    // Whop authoritative verification: accepts either `pay_...` (from Whop's
    // redirect query params) or `ch_...` (checkout configuration ID), and
    // credits idempotently using `whop_payment_<paymentId>` (shared with webhook).
    if (provider === "whop") {
      const payment = body.checkoutId.startsWith("pay_")
        ? await getWhopPayment(body.checkoutId)
        : await findWhopPaymentByCheckoutConfigId(body.checkoutId);
      if (!payment) {
        return NextResponse.json(
          {
            status: "pending",
            credited: false,
            balanceMicroUsd: ctx.profile.balance_micro_usd,
          },
          { status: 202 }
        );
      }

      const ownerId = payment.metadata?.user_id?.trim() || "";
      if (ownerId && ownerId !== ctx.userId) {
        return NextResponse.json(
          { error: "Checkout payment does not belong to this account" },
          { status: 403 }
        );
      }

      const status = (payment.status || "").toLowerCase();
      const substatus = (payment.substatus || "").toLowerCase();
      if (
        substatus === "refunded" ||
        substatus === "auto_refunded" ||
        substatus === "canceled" ||
        status === "refunded" ||
        status === "canceled"
      ) {
        return NextResponse.json(
          { error: `Payment is ${substatus || status} and cannot be credited` },
          { status: 400 }
        );
      }

      const isPaid = status === "paid" || substatus === "succeeded";
      if (!isPaid) {
        return NextResponse.json(
          {
            status: substatus || status || "pending",
            credited: false,
            balanceMicroUsd: ctx.profile.balance_micro_usd,
          },
          { status: 202 }
        );
      }

      const topup = resolveWhopTopUp({
        metadataAmountUsd: payment.metadata?.amount_usd,
        subtotalUsd: extractWhopMoneyUsd(payment.subtotal),
        totalUsd:
          extractWhopMoneyUsd(payment.usd_total) ??
          extractWhopMoneyUsd(payment.total),
      });

      if (!topup) {
        return NextResponse.json(
          { error: "Unrecognized credit top-up on Whop payment" },
          { status: 400 }
        );
      }

      const result = await applyLedgerTransaction({
        userId: ctx.userId,
        type: "topup",
        amountMicroUsd: topup.amountMicroUsd,
        referenceId: buildWhopPaymentReferenceId(payment.id),
        note: `Whop top-up (${topup.label})`,
      });

      if (!result.duplicate) {
        const amountLabel = formatMicroUsd(topup.amountMicroUsd);
        void sendOperatorAlert({
          category: "revenue",
          severity: "info",
          icon: "💰",
          title: "Credit Top-Up Received",
          subtitle: `+${amountLabel} via Whop`,
          message: `${ctx.email} topped up ${amountLabel}.`,
          fields: {
            User: ctx.email,
            Amount: `+${amountLabel}`,
            "New Balance": formatMicroUsd(result.balanceMicroUsd),
            "Payment ID": payment.id,
          },
          fieldsFirst: true,
        }).catch(() => {});
      }

      if (payment.checkout_configuration_id) {
        void deleteWhopCheckoutConfiguration(payment.checkout_configuration_id);
      }

      return NextResponse.json({
        status: "completed",
        credited: true,
        duplicate: result.duplicate,
        addedMicroUsd: topup.amountMicroUsd,
        amountUsd: topup.amountUsd,
        orderId: payment.id,
        balanceMicroUsd: result.balanceMicroUsd,
      });
    }

    const referenceId = buildKelviqCheckoutReferenceId(body.checkoutId);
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
