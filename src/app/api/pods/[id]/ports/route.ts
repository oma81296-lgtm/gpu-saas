import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { APPWRITE_CONFIG, PodDoc } from "@/lib/appwrite/config";
import { AuthError, createAdminAppwrite, requireAuth } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { editLiumPod, getLiumPod, getLiumTemplate } from "@/lib/lium/client";
import { toPublicPod } from "@/lib/public-docs";

const updatePortsSchema = z.object({
  ports: z
    .array(z.number().int().min(1).max(65535))
    .min(1, "Specify at least one port")
    .max(30, "At most 30 ports can be exposed"),
});

function sanitizeVolumes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ["/root"];
  const valid = raw
    .filter((v): v is string => typeof v === "string" && v.trim().startsWith("/"))
    .map((v) => v.trim())
    .filter(
      (v) =>
        v !== "/mnt" &&
        !v.startsWith("/mnt/") &&
        v !== "/lium-cipher" &&
        !v.startsWith("/lium-cipher/")
    );
  return valid.length > 0 ? valid : ["/root"];
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth(req);
    const { id } = await context.params;
    const body = updatePortsSchema.parse(await req.json());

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

    if (pod.status !== "running") {
      return NextResponse.json(
        { error: "Ports can only be edited while the pod is running." },
        { status: 409 }
      );
    }

    // Always keep SSH port 22 exposed so the pod remains reachable
    const nextPorts = Array.from(new Set([22, ...body.ports])).sort(
      (a, b) => a - b
    );

    const live = (await getLiumPod(pod.lium_pod_id)) as unknown as Record<
      string,
      unknown
    >;

    let tpl: Record<string, unknown> | null =
      live.template && typeof live.template === "object"
        ? (live.template as Record<string, unknown>)
        : null;

    if ((!tpl || typeof tpl.docker_image !== "string") && typeof live.template_id === "string") {
      try {
        tpl = await getLiumTemplate(live.template_id);
      } catch {
        // Fall through to validation error below if docker_image is still missing
      }
    }

    if (!tpl || typeof tpl.docker_image !== "string" || !tpl.docker_image.trim()) {
      return NextResponse.json(
        {
          error:
            "Could not load the pod's current container configuration to update ports.",
        },
        { status: 422 }
      );
    }

    const environment: Record<string, string> = {};
    if (tpl.environment && typeof tpl.environment === "object" && !Array.isArray(tpl.environment)) {
      for (const [k, v] of Object.entries(tpl.environment as Record<string, unknown>)) {
        if (v !== null && v !== undefined) {
          environment[k] = String(v);
        }
      }
    }

    const editPayload: Record<string, unknown> = {
      name:
        typeof tpl.name === "string" && tpl.name.trim()
          ? tpl.name
          : pod.template_name || pod.name,
      docker_image: tpl.docker_image,
      docker_image_tag:
        typeof tpl.docker_image_tag === "string" ? tpl.docker_image_tag : null,
      docker_image_digest:
        typeof tpl.docker_image_digest === "string" ? tpl.docker_image_digest : "",
      category:
        typeof tpl.category === "string" && tpl.category ? tpl.category : "DOCKER",
      volumes: sanitizeVolumes(tpl.volumes),
      environment,
      entrypoint: typeof tpl.entrypoint === "string" ? tpl.entrypoint : "",
      internal_ports: nextPorts,
      is_private: true,
    };

    if (typeof tpl.description === "string") {
      editPayload.description = tpl.description;
    }
    if (typeof tpl.startup_commands === "string") {
      editPayload.startup_commands = tpl.startup_commands;
    }
    if (typeof tpl.docker_credential_id === "string" && tpl.docker_credential_id) {
      editPayload.docker_credential_id = tpl.docker_credential_id;
    }
    if (typeof tpl.supports_docker === "boolean") {
      editPayload.supports_docker = tpl.supports_docker;
    }
    if (typeof tpl.supports_volume_encryption === "boolean") {
      editPayload.supports_volume_encryption = tpl.supports_volume_encryption;
    }

    await editLiumPod(pod.lium_pod_id, editPayload);

    // Editing ports restarts the container; mark as "starting" so the UI polls
    // until the container is back online with the updated port mappings.
    const updated = await databases.updateDocument(
      databaseId,
      collections.pods,
      pod.$id,
      { status: "starting" }
    );

    return NextResponse.json({
      pod: toPublicPod(updated as unknown as PodDoc),
      ports: nextPorts,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
