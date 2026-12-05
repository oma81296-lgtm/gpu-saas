import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { assertNotSanctionedCountry } from "@/lib/compliance";
import { createCreemCheckout } from "@/lib/creem";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const checkoutSchema = z.object({
  packId: z.enum(["pack_10", "pack_25", "pack_50", "pack_100"]),
  mode: z.enum(["overlay", "hosted"]).optional().default("overlay"),
});

export async function POST(req: NextRequest) {
  try {
    assertNotSanctionedCountry(req);
    const ctx = await requireAuth(req);

    const rl = checkRateLimit({
      bucket: "billing:checkout",
      key: ctx.userId,
      limit: 10,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return createRateLimitResponse(
        rl,
        "Too many checkout attempts. Please wait a minute before trying again."
      );
    }

    const body = checkoutSchema.parse(await req.json());

    const session = await createCreemCheckout({
      packId: body.packId,
      userId: ctx.userId,
      email: ctx.email,
      mode: body.mode,
    });

    return NextResponse.json(session);
  } catch (err) {
    return handleApiError(err);
  }
}
