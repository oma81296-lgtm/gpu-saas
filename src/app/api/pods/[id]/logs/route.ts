import { NextRequest, NextResponse } from "next/server";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { fetchPodLogsStream } from "@/lib/lium/client";

export const dynamic = "force-dynamic";

function sanitizeLogChunk(text: string): string {
  return text
    .replace(/https?:\/\/[^\s"'<>]*lium[^\s"'<>]*/gi, "")
    .replace(/\blium(\.io)?\b/gi, "compute-node");
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;

    const { databases } = createAdminAppwrite();
    const pod = (await databases.getDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.pods,
      id
    )) as unknown as PodDoc;

    if (pod.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    if (pod.status !== "running" && pod.status !== "starting") {
      return NextResponse.json(
        { error: "Container logs are only available while a pod is active." },
        { status: 409 }
      );
    }

    const tailParam = Number(req.nextUrl.searchParams.get("tail") || "200");
    const tail = Number.isFinite(tailParam)
      ? Math.max(1, Math.min(2000, Math.trunc(tailParam)))
      : 200;
    const followParam = req.nextUrl.searchParams.get("follow");
    const follow = followParam === "true" || followParam === "1";

    const upstreamRes = await fetchPodLogsStream(pod.lium_pod_id, {
      tail,
      follow,
      signal: req.signal,
    });

    if (!upstreamRes.body) {
      return new Response("", {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const reader = upstreamRes.body.getReader();

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            const flushed = decoder.decode();
            if (flushed) {
              controller.enqueue(encoder.encode(sanitizeLogChunk(flushed)));
            }
            controller.close();
            return;
          }
          const decoded = decoder.decode(value, { stream: true });
          if (decoded) {
            controller.enqueue(encoder.encode(sanitizeLogChunk(decoded)));
          }
        } catch (err) {
          if (req.signal.aborted) {
            controller.close();
            return;
          }
          controller.error(err);
        }
      },
      async cancel() {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
      },
    });

    const contentType =
      upstreamRes.headers.get("content-type") ||
      "text/event-stream; charset=utf-8";

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    if (req.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    return handleApiError(err);
  }
}
