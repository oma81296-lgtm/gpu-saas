import { NextRequest, NextResponse } from "next/server";
import { Query } from "node-appwrite";
import { APPWRITE_CONFIG, CreditLedgerDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import {
  TOPUP_DEFAULT_USD,
  TOPUP_MAX_USD,
  TOPUP_MIN_USD,
  TOPUP_PRESETS,
  microUsdToUsd,
} from "@/lib/brand";
import { checkRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

const VALID_LEDGER_TYPES = new Set<CreditLedgerDoc["type"]>([
  "topup",
  "pod_usage",
  "refund",
  "admin_adjustment",
]);

const DEFAULT_PAGE_LIMIT = 25;
const MAX_PAGE_LIMIT = 100;
const MAX_CSV_ROWS = 5000;

function parseLedgerType(raw: string | null): CreditLedgerDoc["type"] | null {
  if (!raw || raw === "all") return null;
  if (VALID_LEDGER_TYPES.has(raw as CreditLedgerDoc["type"])) {
    return raw as CreditLedgerDoc["type"];
  }
  return null;
}

function parsePageLimit(raw: string | null): number {
  if (!raw) return DEFAULT_PAGE_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_PAGE_LIMIT;
  return Math.min(parsed, MAX_PAGE_LIMIT);
}

function sanitizeLedgerNote(note: string | null | undefined): string | null {
  if (!note) return null;
  // Strip legacy `[Admin <email>] ` prefixes so admin emails are never exposed to users
  const cleaned = note.replace(/^\[Admin\s+[^\]]+\]\s*/i, "").trim();
  return cleaned || null;
}

function escapeCsvCell(value: string | number | null | undefined, neutralizeFormula = false): string {
  let str = value == null ? "" : String(value);
  if (neutralizeFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth(req);
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const searchParams = req.nextUrl.searchParams;
    const rawType = searchParams.get("type");
    const typeFilter = parseLedgerType(rawType);
    const format = (searchParams.get("format") || "json").toLowerCase();

    if (rawType && rawType !== "all" && !typeFilter) {
      return NextResponse.json(
        { error: `Invalid ledger type filter: ${rawType}` },
        { status: 400 }
      );
    }

    // CSV export mode: paginate through up to MAX_CSV_ROWS matching ledger entries
    if (format === "csv") {
      const rl = checkRateLimit({
        bucket: "billing:csv-export",
        key: ctx.userId,
        limit: 5,
        windowMs: 60_000,
      });
      if (!rl.allowed) {
        return createRateLimitResponse(
          rl,
          "Too many CSV exports. Please wait a minute before exporting again."
        );
      }

      const rows: CreditLedgerDoc[] = [];
      let cursor: string | null = null;

      while (rows.length < MAX_CSV_ROWS) {
        const batchSize = Math.min(100, MAX_CSV_ROWS - rows.length);
        const queries = [
          Query.equal("user_id", ctx.userId),
          Query.orderDesc("$createdAt"),
          Query.limit(batchSize),
        ];
        if (typeFilter) queries.push(Query.equal("type", typeFilter));
        if (cursor) queries.push(Query.cursorAfter(cursor));

        const res = await databases.listDocuments(
          databaseId,
          collections.creditLedger,
          queries
        );
        const docs = res.documents as unknown as CreditLedgerDoc[];
        if (docs.length === 0) break;

        rows.push(...docs);
        if (docs.length < batchSize) break;
        cursor = docs[docs.length - 1].$id;
      }

      const header = [
        "Date (ISO)",
        "Type",
        "Amount (USD)",
        "Balance After (USD)",
        "Reference ID",
        "Pod ID",
        "Note",
      ].join(",");

      const lines = rows.map((row) =>
        [
          escapeCsvCell(row.$createdAt),
          escapeCsvCell(row.type),
          escapeCsvCell(microUsdToUsd(row.amount_micro_usd).toFixed(6)),
          escapeCsvCell(microUsdToUsd(row.balance_after_micro_usd).toFixed(6)),
          escapeCsvCell(row.reference_id || "", true),
          escapeCsvCell(row.pod_id || "", true),
          escapeCsvCell(sanitizeLedgerNote(row.note) || "", true),
        ].join(",")
      );

      const csv = [header, ...lines].join("\r\n");
      const dateStr = new Date().toISOString().slice(0, 10);
      const filterSuffix = typeFilter || "all";

      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="voltgpu-ledger-${filterSuffix}-${dateStr}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    // JSON mode with cursor pagination and optional type filter
    const limit = parsePageLimit(searchParams.get("limit"));
    const cursor = searchParams.get("cursor")?.trim() || null;

    const queries = [
      Query.equal("user_id", ctx.userId),
      Query.orderDesc("$createdAt"),
      Query.limit(limit + 1),
    ];
    if (typeFilter) queries.push(Query.equal("type", typeFilter));
    if (cursor) queries.push(Query.cursorAfter(cursor));

    const ledgerRes = await databases.listDocuments(
      databaseId,
      collections.creditLedger,
      queries
    );

    const docs = ledgerRes.documents as unknown as CreditLedgerDoc[];
    const hasMore = docs.length > limit;
    const pageItems = (hasMore ? docs.slice(0, limit) : docs).map((row) => ({
      ...row,
      note: sanitizeLedgerNote(row.note),
    }));
    const nextCursor =
      hasMore && pageItems.length > 0 ? pageItems[pageItems.length - 1].$id : null;

    return NextResponse.json({
      balanceMicroUsd: ctx.profile.balance_micro_usd,
      presets: TOPUP_PRESETS,
      topupLimits: {
        minUsd: TOPUP_MIN_USD,
        maxUsd: TOPUP_MAX_USD,
        defaultUsd: TOPUP_DEFAULT_USD,
      },
      ledger: pageItems,
      pagination: {
        limit,
        hasMore,
        nextCursor,
        total: ledgerRes.total,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
