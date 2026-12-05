import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-error";
import { getPublicMarketplaceNodes } from "@/lib/marketplace";

export async function GET(req: NextRequest) {
  try {
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const { generatedAt, nodes } = await getPublicMarketplaceNodes(forceRefresh);

    return NextResponse.json(
      {
        generatedAt,
        totalSecureNodes: nodes.length,
        nodes,
      },
      {
        headers: {
          "Cache-Control": forceRefresh
            ? "private, no-store"
            : "public, s-maxage=15, stale-while-revalidate=45",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
