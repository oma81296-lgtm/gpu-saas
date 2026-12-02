import { NextRequest, NextResponse } from "next/server";
import { ID } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import {
  AuthError,
  createAdminAppwrite,
  requireSessionAuth,
} from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import {
  ALLOWED_ATTACHMENT_EXTENSIONS,
  getFileExtension,
  MAX_ATTACHMENT_BYTES,
} from "@/lib/support";

export async function POST(req: NextRequest) {
  try {
    await requireSessionAuth(req);
    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      throw new AuthError("Missing file upload", 400);
    }

    if (file.size <= 0) {
      throw new AuthError("File is empty", 400);
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new AuthError("File exceeds the 10 MB limit", 400);
    }

    const safeName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 180) || "attachment";
    const ext = getFileExtension(safeName);
    if (!ext || !ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
      throw new AuthError(
        `Unsupported file type (.${ext || "unknown"}). Allowed: png, jpg, webp, gif, pdf, txt, log, json, csv, md.`,
        400
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const { storage } = createAdminAppwrite();
    const created = await storage.createFile({
      bucketId: APPWRITE_CONFIG.buckets.supportAttachments,
      fileId: ID.unique(),
      file: InputFile.fromBuffer(buffer, safeName),
    });

    return NextResponse.json(
      {
        attachment: {
          fileId: created.$id,
          name: safeName,
          mimeType: file.type || created.mimeType || "application/octet-stream",
          sizeBytes: file.size,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
