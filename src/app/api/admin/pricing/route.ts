import { NextRequest, NextResponse } from "next/server";
import { ID, Query } from "node-appwrite";
import { z } from "zod";
import { APPWRITE_CONFIG, PricingRuleDoc } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { fetchPublicNodes } from "@/lib/lium/client";
import {
  DEFAULT_MARKUP_PERCENT,
  DEFAULT_MIN_RELIABILITY,
  getLiveGpuModelSummaries,
} from "@/lib/pricing";

const createRuleSchema = z
  .object({
    scope: z.enum(["global", "gpu_model", "storage"]),
    gpuModel: z.string().trim().max(128).nullable().optional(),
    markupPercent: z.number().finite().min(0).max(500),
    minReliabilityScore: z.number().finite().min(0).max(100).default(90),
    enabled: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.scope === "gpu_model") {
      if (!data.gpuModel || data.gpuModel.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gpuModel"],
          message: "GPU model is required for per-GPU pricing rules.",
        });
      }
    }
  });

const updateRuleSchema = z.object({
  id: z.string().min(1),
  gpuModel: z.string().trim().min(1).max(128).optional(),
  markupPercent: z.number().finite().min(0).max(500).optional(),
  minReliabilityScore: z.number().finite().min(0).max(100).optional(),
  enabled: z.boolean().optional(),
});

function sortPricingRulesForDisplay(rules: PricingRuleDoc[]): PricingRuleDoc[] {
  const scopeRank = (s: PricingRuleDoc["scope"]) =>
    s === "global" ? 0 : s === "storage" ? 1 : 2;
  return [...rules].sort((a, b) => {
    if (a.scope !== b.scope) return scopeRank(a.scope) - scopeRank(b.scope);
    // Enabled rules before disabled rules
    const aEnabled = a.enabled !== false;
    const bEnabled = b.enabled !== false;
    if (aEnabled !== bEnabled) return aEnabled ? -1 : 1;
    // Alphabetical by GPU model
    return (a.gpu_model || "").localeCompare(b.gpu_model || "");
  });
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { databases } = createAdminAppwrite();
    const [res, feed] = await Promise.all([
      databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.pricingRules,
        [Query.limit(100)]
      ),
      fetchPublicNodes().catch(() => null),
    ]);

    const rules = sortPricingRulesForDisplay(
      res.documents as unknown as PricingRuleDoc[]
    );
    const availableGpuModels = feed?.nodes
      ? getLiveGpuModelSummaries(feed.nodes)
      : [];

    return NextResponse.json({
      rules,
      availableGpuModels,
      defaults: {
        markupPercent: DEFAULT_MARKUP_PERCENT,
        minReliabilityScore: DEFAULT_MIN_RELIABILITY,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = createRuleSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();

    const existingRes = await databases.listDocuments(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pricingRules,
      [Query.limit(100)]
    );
    const existingRules = existingRes.documents as unknown as PricingRuleDoc[];

    if (body.scope === "global") {
      const existingGlobal = existingRules.find((r) => r.scope === "global");
      if (existingGlobal) {
        return NextResponse.json(
          {
            error:
              "A Global Default rule already exists. Edit the existing Global Default rule instead.",
          },
          { status: 409 }
        );
      }
    } else if (body.scope === "storage") {
      const existingStorage = existingRules.find((r) => r.scope === "storage");
      if (existingStorage) {
        return NextResponse.json(
          {
            error:
              "A Storage & Volumes rule already exists. Edit the existing Storage rule instead.",
          },
          { status: 409 }
        );
      }
    } else {
      const normalizedTarget = body.gpuModel!.trim().toLowerCase();
      const duplicate = existingRules.find(
        (r) =>
          r.scope === "gpu_model" &&
          r.gpu_model &&
          r.gpu_model.trim().toLowerCase() === normalizedTarget
      );
      if (duplicate) {
        return NextResponse.json(
          {
            error: `A pricing rule for "${duplicate.gpu_model}" already exists. Edit it instead.`,
          },
          { status: 409 }
        );
      }
    }

    const doc = await databases.createDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pricingRules,
      ID.unique(),
      {
        scope: body.scope,
        gpu_model: body.scope === "gpu_model" ? body.gpuModel!.trim() : null,
        markup_percent: body.markupPercent,
        min_reliability_score: body.minReliabilityScore,
        enabled: body.enabled,
      }
    );

    return NextResponse.json({ rule: doc }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = updateRuleSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();

    const patch: Record<string, unknown> = {};
    if (body.markupPercent !== undefined) patch.markup_percent = body.markupPercent;
    if (body.minReliabilityScore !== undefined)
      patch.min_reliability_score = body.minReliabilityScore;
    if (body.enabled !== undefined) patch.enabled = body.enabled;

    if (body.gpuModel !== undefined) {
      const existingRes = await databases.listDocuments(
        APPWRITE_CONFIG.databaseId,
        APPWRITE_CONFIG.collections.pricingRules,
        [Query.limit(100)]
      );
      const existingRules = existingRes.documents as unknown as PricingRuleDoc[];
      const target = existingRules.find((r) => r.$id === body.id);
      if (!target) {
        return NextResponse.json(
          { error: "Pricing rule not found." },
          { status: 404 }
        );
      }
      if (target.scope !== "gpu_model") {
        return NextResponse.json(
          { error: "Cannot set gpuModel on a Global or Storage pricing rule." },
          { status: 400 }
        );
      }
      const normalizedTarget = body.gpuModel.trim().toLowerCase();
      const duplicate = existingRules.find(
        (r) =>
          r.$id !== body.id &&
          r.scope === "gpu_model" &&
          r.gpu_model &&
          r.gpu_model.trim().toLowerCase() === normalizedTarget
      );
      if (duplicate) {
        return NextResponse.json(
          {
            error: `Another pricing rule for "${duplicate.gpu_model}" already exists.`,
          },
          { status: 409 }
        );
      }
      patch.gpu_model = body.gpuModel.trim();
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json(
        { error: "No fields provided to update." },
        { status: 400 }
      );
    }

    const doc = await databases.updateDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pricingRules,
      body.id,
      patch
    );

    return NextResponse.json({ rule: doc });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireAdmin(req);
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }
    const { databases } = createAdminAppwrite();
    await databases.deleteDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pricingRules,
      id
    );
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
