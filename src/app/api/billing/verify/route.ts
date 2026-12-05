import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { sendOperatorAlert } from "@/lib/alerts";
import { formatMicroUsd } from "@/lib/brand";
import {
  buildCreemOrderReferenceId,
  getCreemCheckout,
  resolveAuthoritativeCreditPack,
  verifyCreemRedirectSignature,
} from "@/lib/creem";
import { applyLedgerTransaction } from "@/lib/ledger";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const verifySchema = z.object({
  checkoutId: z.string().min(4).max(128),
  redirectQuery: z.string().max(2048).optional(),
});

/**
 * Authoritative server-side verification for completed Creem overlay or hosted checkouts.
 * Never trusts client callbacks alone: queries Creem's API directly, verifies
 * ownership (`metadata.user_id === ctx.userId`) and product -> credit pack mapping,
 * and idempotently credits the wallet using the canonical `creem_order_<id>` key.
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

    // If a hosted-checkout return query string with a signature is supplied, validate it first.
    if (body.redirectQuery && body.redirectQuery.includes("signature=")) {
      if (!verifyCreemRedirectSignature(body.redirectQuery)) {
        return NextResponse.json(
          { error: "Invalid checkout return signature" },
          { status: 400 }
        );
      }
    }

    const checkout = await getCreemCheckout(body.checkoutId);
    if (!checkout) {
      return NextResponse.json(
        { status: "pending", credited: false },
        { status: 202 }
      );
    }

    const metadata = checkout.metadata || {};
    if (metadata.user_id !== ctx.userId) {
      return NextResponse.json(
        { error: "Checkout session does not belong to this account" },
        { status: 403 }
      );
    }

    const orderStatus = (checkout.order?.status || "").toLowerCase();
    if (orderStatus === "refunded" || orderStatus === "canceled" || orderStatus === "cancelled") {
      return NextResponse.json(
        { error: `Checkout order is ${orderStatus} and cannot be credited` },
        { status: 400 }
      );
    }

    const isCompleted =
      checkout.status === "completed" || orderStatus === "paid";

    if (!isCompleted) {
      return NextResponse.json(
        {
          status: checkout.status || "pending",
          credited: false,
          balanceMicroUsd: ctx.profile.balance_micro_usd,
        },
        { status: 202 }
      );
    }

    const pack = resolveAuthoritativeCreditPack({
      productId: checkout.product?.id,
      packId: metadata.pack_id,
    });

    if (!pack) {
      return NextResponse.json(
        { error: "Unrecognized credit pack on checkout session" },
        { status: 400 }
      );
    }

    const orderId = checkout.order?.id?.trim();
    if (!orderId) {
      // Wait for Creem to attach the canonical order ID rather than falling back
      // to checkout.id, which could diverge from the webhook's reference_id.
      return NextResponse.json(
        {
          status: "pending",
          credited: false,
          balanceMicroUsd: ctx.profile.balance_micro_usd,
        },
        { status: 202 }
      );
    }

    const result = await applyLedgerTransaction({
      userId: ctx.userId,
      type: "topup",
      amountMicroUsd: pack.microUsd,
      referenceId: buildCreemOrderReferenceId(orderId),
      note: `Creem top-up (${pack.label})`,
    });

    if (!result.duplicate) {
      const amountLabel = formatMicroUsd(pack.microUsd);
      void sendOperatorAlert({
        category: "revenue",
        severity: "info",
        icon: "💰",
        title: "Credit Top-Up Received",
        subtitle: `+${amountLabel} via Creem`,
        message: `${ctx.email} topped up ${amountLabel} (${pack.label}).`,
        fields: {
          User: ctx.email,
          Amount: `+${amountLabel}`,
          "New Balance": formatMicroUsd(result.balanceMicroUsd),
          Pack: pack.label,
          "Order ID": String(orderId),
        },
        fieldsFirst: true,
      }).catch(() => {});
    }

    return NextResponse.json({
      status: "completed",
      credited: true,
      duplicate: result.duplicate,
      addedMicroUsd: pack.microUsd,
      packLabel: pack.label,
      orderId,
      balanceMicroUsd: result.balanceMicroUsd,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
