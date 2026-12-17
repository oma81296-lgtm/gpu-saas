import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { createKelviqPortalSession } from "@/lib/kelviq";
import { getActivePaymentProvider } from "@/lib/payment-provider";
import { getWhopOrdersPortalUrl } from "@/lib/whop";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);

    const rl = checkRateLimit({
      bucket: "billing:portal",
      key: ctx.userId,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return createRateLimitResponse(
        rl,
        "Too many portal requests. Please wait a minute before trying again."
      );
    }

    if (getActivePaymentProvider() === "whop") {
      return NextResponse.json({ portalUrl: getWhopOrdersPortalUrl() });
    }

    const session = await createKelviqPortalSession(ctx.userId);
    return NextResponse.json(session);
  } catch (err) {
    return handleApiError(err);
  }
}
