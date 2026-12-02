import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-error";
import { getCuratedTemplates } from "@/lib/marketplace";
import { toPublicCuratedTemplate } from "@/lib/public-docs";

export async function GET() {
  try {
    const templates = (await getCuratedTemplates()).map(toPublicCuratedTemplate);
    return NextResponse.json({ templates });
  } catch (err) {
    return handleApiError(err);
  }
}
