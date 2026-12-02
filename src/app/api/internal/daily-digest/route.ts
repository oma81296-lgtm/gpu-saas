import { NextRequest, NextResponse } from "next/server";
import { runDailyOpsDigest } from "@/lib/workers/daily-digest";

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.INTERNAL_CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization") || "";
  return auth === `Bearer ${secret}`;
}

export async function POST(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await runDailyOpsDigest();
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    console.error("[internal:daily-digest]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Daily digest failed" },
      { status: 500 }
    );
  }
}
