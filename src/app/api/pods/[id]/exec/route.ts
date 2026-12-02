import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import {
  AuthError,
  createAdminAppwrite,
  requireAuth,
} from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { assertAllowedWorkload } from "@/lib/compliance";
import { getLiumPod, isLiumConfigured } from "@/lib/lium/client";
import { execCommandInPod, isPlatformExecConfigured } from "@/lib/pod-exec";

export const runtime = "nodejs";

const execSchema = z.object({
  command: z.string().trim().min(1, "Command is required").max(8000),
  timeoutSec: z.number().int().min(1).max(25).optional().default(20),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    if (!isPlatformExecConfigured()) {
      return NextResponse.json(
        { error: "Platform SSH execution is not configured on this server." },
        { status: 503 }
      );
    }

    const { id } = await context.params;
    const body = execSchema.parse(await req.json());
    assertAllowedWorkload({ startupCommands: body.command });

    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const pod = (await databases.getDocument(
      databaseId,
      collections.pods,
      id
    )) as unknown as PodDoc;

    if (pod.user_id !== ctx.userId && ctx.profile.role !== "admin") {
      throw new AuthError("Forbidden", 403);
    }

    if (pod.status === "stopped" || pod.status === "failed" || pod.status === "fault_closed") {
      return NextResponse.json(
        { error: `Pod is ${pod.status} and cannot execute commands.` },
        { status: 409 }
      );
    }

    let sshCommand = pod.ssh_command || null;
    // Always refresh from live pod when still starting or missing SSH endpoint,
    // because starting_ssh_connect_cmd can differ from the final ssh_connect_cmd.
    if ((!sshCommand || pod.status === "starting") && isLiumConfigured()) {
      try {
        const live = await getLiumPod(pod.lium_pod_id);
        const liveSsh = live.ssh_connect_cmd || live.starting_ssh_connect_cmd || null;
        if (liveSsh) {
          sshCommand = liveSsh;
          const liveStatus = (live.status || "").toLowerCase();
          const nextStatus =
            liveStatus === "running" || liveStatus === "active" || liveStatus === "ready"
              ? "running"
              : pod.status;
          if (liveSsh !== pod.ssh_command || nextStatus !== pod.status) {
            await databases
              .updateDocument(databaseId, collections.pods, pod.$id, {
                ssh_command: liveSsh,
                status: nextStatus,
                jupyter_url: live.jupyter_url || pod.jupyter_url || null,
              })
              .catch(() => {});
          }
        }
      } catch {
        // handled below
      }
    }

    if (!sshCommand) {
      return NextResponse.json(
        {
          error:
            "Pod SSH endpoint is not ready yet. Wait a few seconds for the pod to finish starting and try again.",
        },
        { status: 409 }
      );
    }

    const result = await execCommandInPod({
      sshCommand,
      command: body.command,
      timeoutMs: body.timeoutSec * 1000,
    });

    return NextResponse.json({ result });
  } catch (err) {
    return handleApiError(err);
  }
}
