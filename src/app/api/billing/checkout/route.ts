import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { TOPUP_MAX_USD, TOPUP_MIN_USD } from "@/lib/brand";
import { assertNotSanctionedCountry, getRequestCountryCode } from "@/lib/compliance";
import { createPaymentCheckout } from "@/lib/payments";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const checkoutSchema = z.object({
  amountUsd: z
    .number()
    .int("Amount must be a whole dollar amount")
    .min(TOPUP_MIN_USD, `Minimum top-up is $${TOPUP_MIN_USD}`)
    .max(TOPUP_MAX_USD, `Maximum top-up is $${TOPUP_MAX_USD}`),
});

export async function POST(req: NextRequest) {
  try {
    assertNotSanctionedCountry(req);
    const ctx = await requireAuth(req);

    const rl = checkRateLimit({
      bucket: "billing:checkout",
      key: ctx.userId,
      limit: 5,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return createRateLimitResponse(
        rl,
        "Too many checkout attempts. Please wait a few minutes before trying again."
      );
    }

    const body = checkoutSchema.parse(await req.json());
    const forwardedFor = req.headers.get("x-forwarded-for");
    const ipAddress = forwardedFor
      ? forwardedFor.split(",")[0]?.trim() || null
      : req.headers.get("x-real-ip")?.trim() || null;

    const session = await createPaymentCheckout({
      amountUsd: body.amountUsd,
      userId: ctx.userId,
      email: ctx.email,
      countryCode: getRequestCountryCode(req),
      ipAddress,
    });

    return NextResponse.json(session);
  } catch (err) {
    return handleApiError(err);
  }
}
