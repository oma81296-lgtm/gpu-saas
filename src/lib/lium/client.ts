import type {
  LiumAccountEvent,
  LiumBackupConfig,
  LiumBackupLog,
  LiumCreateTemplateRequest,
  LiumExecutorDetail,
  LiumPartnerRentalsResponse,
  LiumPod,
  LiumPublicNodesResponse,
  LiumRentPodRequest,
  LiumResetGpuResponse,
  LiumTemplate,
  LiumUserMe,
  LiumVolume,
  LiumVolumeCostRow,
} from "./types";

const LIUM_BASE = (process.env.LIUM_API_BASE_URL || "https://lium.io/api").replace(
  /\/$/,
  ""
);

export class LiumApiError extends Error {
  status: number;
  code?: string;
  hint?: string;
  requestId?: string;

  constructor(
    message: string,
    status: number,
    details?: { code?: string; hint?: string; request_id?: string }
  ) {
    super(message);
    this.name = "LiumApiError";
    this.status = status;
    this.code = details?.code;
    this.hint = details?.hint;
    this.requestId = details?.request_id;
  }
}

export function isLiumConfigured(): boolean {
  return Boolean(
    process.env.LIUM_API_KEY &&
      process.env.LIUM_API_KEY !== "sk_your_lium_api_key_here"
  );
}

function getLiumApiKey(): string {
  const key = process.env.LIUM_API_KEY;
  if (!key || key === "sk_your_lium_api_key_here") {
    throw new LiumApiError(
      "Upstream compute provider API key is not configured on the server.",
      503,
      { code: "lium_not_configured" }
    );
  }
  return key;
}

async function liumFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  const { method = "GET", body, headers = {}, requireAuth = true } = options;
  const reqHeaders: Record<string, string> = {
    Accept: "application/json",
    ...headers,
  };

  if (requireAuth) {
    reqHeaders["X-API-Key"] = getLiumApiKey();
  }
  if (body !== undefined) {
    reqHeaders["Content-Type"] = "application/json";
  }

  const res = await fetch(`${LIUM_BASE}${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errObj = (json?.error as Record<string, string> | undefined) || {};
    const detailMsg =
      typeof json?.detail === "string"
        ? json.detail
        : Array.isArray(json?.detail)
          ? json.detail
              .map((d) =>
                typeof d === "string"
                  ? d
                  : typeof (d as Record<string, unknown>)?.msg === "string"
                    ? String((d as Record<string, unknown>).msg)
                    : ""
              )
              .filter(Boolean)
              .join("; ") || null
          : null;
    const msg =
      errObj.message ||
      (typeof json?.message === "string" ? json.message : null) ||
      detailMsg ||
      `Upstream compute API error (${res.status})`;
    throw new LiumApiError(msg, res.status, {
      code: errObj.code,
      hint: errObj.hint,
      request_id: errObj.request_id || (json?.request_id as string | undefined),
    });
  }

  return (json ?? ({} as unknown)) as T;
}

// ---------------------------------------------------------------------------
// 60-second in-memory cache for Public Nodes Feed (60 req/min IP limit)
// with in-flight promise deduplication and force-refresh cooldown
// ---------------------------------------------------------------------------
let cachedNodes: { data: LiumPublicNodesResponse; fetchedAt: number } | null =
  null;
let inFlightNodesFetch: Promise<LiumPublicNodesResponse> | null = null;
const NODES_TTL_MS = 60_000;
const FORCE_REFRESH_COOLDOWN_MS = 10_000;

export async function fetchPublicNodes(
  forceRefresh = false
): Promise<LiumPublicNodesResponse> {
  const now = Date.now();
  if (cachedNodes) {
    const ageMs = now - cachedNodes.fetchedAt;
    if (!forceRefresh && ageMs < NODES_TTL_MS) {
      return cachedNodes.data;
    }
    // Enforce a minimum cooldown on forceRefresh so unauthenticated ?refresh=1
    // calls cannot exhaust Lium's 60 req/min per-IP rate limit.
    if (forceRefresh && ageMs < FORCE_REFRESH_COOLDOWN_MS) {
      return cachedNodes.data;
    }
  }

  // Coalesce concurrent cold-cache or refresh requests into a single upstream call
  if (inFlightNodesFetch) {
    return inFlightNodesFetch;
  }

  inFlightNodesFetch = (async () => {
    const publicNodesPromise = liumFetch<LiumPublicNodesResponse>(
      "/public/v1/nodes",
      { requireAuth: false }
    );

    // Enrich with authenticated /executors metadata (removal_at, scheduled_notice)
    // so nodes scheduled for removal or maintenance can be filtered out server-side.
    const executorsPromise = isLiumConfigured()
      ? liumFetch<LiumExecutorDetail[] | { executors?: LiumExecutorDetail[] }>(
          "/executors?size=1000"
        ).catch(() => null)
      : Promise.resolve(null);

    const [data, executorsRaw] = await Promise.all([
      publicNodesPromise,
      executorsPromise,
    ]);

    const executorList = Array.isArray(executorsRaw)
      ? executorsRaw
      : executorsRaw?.executors || [];

    if (executorList.length > 0 && Array.isArray(data.nodes)) {
      const removalMetaById = new Map<
        string,
        Pick<LiumExecutorDetail, "removal_at" | "scheduled_notice">
      >();
      for (const ex of executorList) {
        if (ex?.id && (ex.removal_at || ex.scheduled_notice)) {
          removalMetaById.set(ex.id, {
            removal_at: ex.removal_at ?? null,
            scheduled_notice: ex.scheduled_notice ?? null,
          });
        }
      }

      if (removalMetaById.size > 0) {
        data.nodes = data.nodes.map((node) => {
          const meta = removalMetaById.get(node.id);
          return meta ? { ...node, ...meta } : node;
        });
      }
    }

    cachedNodes = { data, fetchedAt: Date.now() };
    return data;
  })().finally(() => {
    inFlightNodesFetch = null;
  });

  return inFlightNodesFetch;
}

// ---------------------------------------------------------------------------
// Resell Pod Lifecycle (tags every rental with X-Customer-Ref)
// ---------------------------------------------------------------------------
export function sanitizeCustomerRef(userId: string): string {
  // Lium allows 1-64 chars matching [A-Za-z0-9._:-]
  return userId.replace(/[^A-Za-z0-9._:-]/g, "_").slice(0, 64);
}

export async function rentPod(
  executorUuid: string,
  customerUserId: string,
  payload: LiumRentPodRequest
): Promise<LiumPod> {
  const raw = await liumFetch<
    Partial<LiumPod> & {
      pod_id?: string;
      success?: boolean;
      pod?: Partial<LiumPod> & { pod_id?: string };
    }
  >(`/executors/${encodeURIComponent(executorUuid)}/rent`, {
    method: "POST",
    headers: {
      "X-Customer-Ref": sanitizeCustomerRef(customerUserId),
    },
    body: payload,
  });

  // Lium's rent endpoint returns { success: true, pod_id: "..." } rather than a full LiumPod with `id`.
  const resolvedId =
    raw?.id || raw?.pod_id || raw?.pod?.id || raw?.pod?.pod_id || null;

  if (resolvedId) {
    // If the response already includes full pod fields, normalize `id` and return.
    if (raw?.status && raw?.id) {
      return raw as LiumPod;
    }
    try {
      const fullPod = await getLiumPod(String(resolvedId));
      if (fullPod?.id) {
        return fullPod;
      }
    } catch {
      // Pod may take a moment to appear on GET /pods/{id}; return minimal normalized record.
    }
    return {
      ...(raw?.pod || {}),
      ...raw,
      id: String(resolvedId),
      pod_name: raw?.pod_name || payload.pod_name,
      executor_id: raw?.executor_id || executorUuid,
      status: raw?.status || "PENDING",
    } as LiumPod;
  }

  // Fallback: locate the newly created pod by name + executor_id
  const pods = await listLiumPods();
  const match = pods.find(
    (p) =>
      p.pod_name === payload.pod_name &&
      (!p.executor_id || p.executor_id === executorUuid)
  );
  if (match?.id) {
    return match;
  }

  throw new LiumApiError(
    `Lium rent succeeded but no pod_id was returned for "${payload.pod_name}"`,
    502,
    { code: "missing_pod_id" }
  );
}

export async function createTemporaryTemplate(
  payload: LiumCreateTemplateRequest
): Promise<LiumTemplate> {
  return liumFetch<LiumTemplate>("/templates", {
    method: "POST",
    body: {
      is_private: true,
      is_temporary: true,
      one_time_template: true,
      ...payload,
    },
  });
}

export async function getLiumTemplate(
  templateId: string
): Promise<Record<string, unknown>> {
  return liumFetch<Record<string, unknown>>(
    `/templates/${encodeURIComponent(templateId)}`
  );
}

export async function listLiumPods(): Promise<LiumPod[]> {
  try {
    const data = await liumFetch<LiumPod[] | { pods?: LiumPod[] }>("/pods");
    if (Array.isArray(data)) return data;
    return data.pods || [];
  } catch (err) {
    // Lium returns 402 on GET /pods when account has $0 balance and 0 pods
    if (err instanceof LiumApiError && err.status === 402) {
      return [];
    }
    throw err;
  }
}

export async function getLiumPod(podId: string): Promise<LiumPod> {
  return liumFetch<LiumPod>(`/pods/${encodeURIComponent(podId)}`);
}

export async function editLiumPod(
  podId: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  return liumFetch<Record<string, unknown>>(
    `/pods/${encodeURIComponent(podId)}`,
    {
      method: "PUT",
      body: payload,
    }
  );
}

export async function rebootLiumPod(
  podId: string,
  options?: { volumeId?: string }
): Promise<unknown> {
  return liumFetch(`/pods/${encodeURIComponent(podId)}/reboot`, {
    method: "POST",
    body: options?.volumeId ? { volume_id: options.volumeId } : {},
  });
}

export async function resetLiumPodGpu(
  podId: string,
  gpuIndices?: number[] | null
): Promise<LiumResetGpuResponse> {
  return liumFetch<LiumResetGpuResponse>(
    `/pods/${encodeURIComponent(podId)}/reset-gpu`,
    {
      method: "POST",
      body: gpuIndices && gpuIndices.length > 0 ? { gpu_indices: gpuIndices } : {},
    }
  );
}

export async function getResetGpuStatus(
  podId: string,
  requestId: string
): Promise<LiumResetGpuResponse> {
  return liumFetch<LiumResetGpuResponse>(
    `/pods/${encodeURIComponent(podId)}/reset-gpu/${encodeURIComponent(requestId)}`
  );
}

export async function deleteLiumPod(podId: string): Promise<unknown> {
  return liumFetch(`/pods/${encodeURIComponent(podId)}`, {
    method: "DELETE",
  });
}

export async function getPodGpuUtilization(
  podId: string
): Promise<Record<string, unknown> | null> {
  try {
    return await liumFetch<Record<string, unknown>>(
      `/pods/${encodeURIComponent(podId)}/gpu-utilization`
    );
  } catch {
    return null;
  }
}

export interface LiumPodEvent {
  id: string;
  created_at?: string | null;
  event_type?: string | null;
  sub_event_type?: string | null;
  pod_id?: string | null;
  pod_name?: string | null;
  actor?: string | null;
  from_status?: string | null;
  to_status?: string | null;
  reason?: string | null;
  detail?: unknown;
  error?: string | null;
}

export async function getPodEvents(podId: string): Promise<LiumPodEvent[]> {
  const data = await liumFetch<LiumPodEvent[] | { events?: LiumPodEvent[] }>(
    `/pods/${encodeURIComponent(podId)}/events`
  );
  if (Array.isArray(data)) return data;
  return data.events || [];
}

export async function fetchPodLogsStream(
  podId: string,
  options: { tail?: number; follow?: boolean; signal?: AbortSignal } = {}
): Promise<Response> {
  const { tail = 200, follow = false, signal } = options;
  const qs = new URLSearchParams({
    tail: String(Math.max(1, Math.min(2000, Math.trunc(tail)))),
    follow: follow ? "true" : "false",
  });

  const res = await fetch(
    `${LIUM_BASE}/pods/${encodeURIComponent(podId)}/logs?${qs.toString()}`,
    {
      method: "GET",
      headers: {
        Accept: "text/event-stream, text/plain, application/json",
        "X-API-Key": getLiumApiKey(),
      },
      cache: "no-store",
      signal,
    }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }
    const errObj = (json?.error as Record<string, string> | undefined) || {};
    const msg =
      errObj.message ||
      (typeof json?.message === "string" ? json.message : null) ||
      `Upstream compute API error (${res.status})`;
    throw new LiumApiError(msg, res.status, {
      code: errObj.code,
      hint: errObj.hint,
      request_id: errObj.request_id || (json?.request_id as string | undefined),
    });
  }

  return res;
}

// ---------------------------------------------------------------------------
// Partners Resell Reporting & Master Account Health
// ---------------------------------------------------------------------------
export async function getPartnerRentals(params: {
  since?: string;
  until?: string;
  groupBy?: "day" | "gpu" | "customer_ref";
}): Promise<LiumPartnerRentalsResponse> {
  const qs = new URLSearchParams();
  if (params.since) qs.set("since", params.since);
  if (params.until) qs.set("until", params.until);
  qs.set("group_by", params.groupBy || "customer_ref");
  return liumFetch<LiumPartnerRentalsResponse>(`/partners/me/rentals?${qs.toString()}`);
}

export async function getMasterAccount(): Promise<{
  raw: LiumUserMe;
  balanceUsd: number;
}> {
  const raw = await liumFetch<LiumUserMe>("/users/me");
  const balanceUsd = Number(
    raw.balance ?? raw.credit_balance ?? raw.usd_balance ?? 0
  );
  return { raw, balanceUsd: Number.isFinite(balanceUsd) ? balanceUsd : 0 };
}

export async function getAccountEvents(params?: {
  since?: string;
  podId?: string;
}): Promise<LiumAccountEvent[]> {
  const qs = new URLSearchParams();
  if (params?.since) qs.set("since", params.since);
  if (params?.podId) qs.set("pod_id", params.podId);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const data = await liumFetch<LiumAccountEvent[] | { events?: LiumAccountEvent[] }>(
    `/users/me/events${suffix}`
  );
  if (Array.isArray(data)) return data;
  return data.events || [];
}

// ---------------------------------------------------------------------------
// Persistent Volumes
// ---------------------------------------------------------------------------
export async function listLiumVolumes(): Promise<LiumVolume[]> {
  const data = await liumFetch<LiumVolume[] | { volumes?: LiumVolume[]; data?: LiumVolume[] }>(
    "/volumes"
  );
  if (Array.isArray(data)) return data;
  return data.volumes || data.data || [];
}

export async function createLiumVolume(payload: {
  name: string;
  description?: string;
}): Promise<LiumVolume> {
  return liumFetch<LiumVolume>("/volumes", {
    method: "POST",
    body: payload,
  });
}

export async function deleteLiumVolume(volumeId: string): Promise<unknown> {
  return liumFetch(`/volumes/${encodeURIComponent(volumeId)}`, {
    method: "DELETE",
  });
}

export async function getLiumVolumeCosts(params: {
  startDate: string;
  endDate: string;
}): Promise<LiumVolumeCostRow[]> {
  const qs = new URLSearchParams({
    start_date: params.startDate,
    end_date: params.endDate,
  });
  const data = await liumFetch<
    LiumVolumeCostRow[] | { data?: LiumVolumeCostRow[] }
  >(`/volumes/costs?${qs.toString()}`);
  if (Array.isArray(data)) return data;
  return data.data || [];
}

// ---------------------------------------------------------------------------
// Pod Backups & Restore
// ---------------------------------------------------------------------------
export async function getPodBackupConfigs(
  podId: string
): Promise<LiumBackupConfig[]> {
  try {
    const data = await liumFetch<
      | LiumBackupConfig
      | LiumBackupConfig[]
      | { data?: LiumBackupConfig[]; configs?: LiumBackupConfig[] }
    >(`/backup-configs/pod/${encodeURIComponent(podId)}`);
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      if ("configs" in data && Array.isArray(data.configs)) return data.configs;
      if ("data" in data && Array.isArray(data.data)) return data.data;
      if ("id" in data && typeof data.id === "string" && data.id) {
        return [data as LiumBackupConfig];
      }
    }
    return [];
  } catch (err) {
    // Lium returns 404 "Backup configuration not found" when a pod has no schedule configured yet
    if (err instanceof LiumApiError && err.status === 404) {
      return [];
    }
    throw err;
  }
}

export async function createBackupConfig(payload: {
  pod_id: string;
  backup_path: string;
  backup_frequency_hours: number;
  retention_days: number;
}): Promise<LiumBackupConfig> {
  return liumFetch<LiumBackupConfig>("/backup-configs", {
    method: "POST",
    body: payload,
  });
}

export async function updateBackupConfig(
  configId: string,
  payload: {
    backup_path: string;
    backup_frequency_hours: number;
    retention_days: number;
  }
): Promise<LiumBackupConfig> {
  return liumFetch<LiumBackupConfig>(
    `/backup-configs/${encodeURIComponent(configId)}`,
    {
      method: "PUT",
      body: payload,
    }
  );
}

export async function deleteBackupConfig(configId: string): Promise<unknown> {
  return liumFetch(`/backup-configs/${encodeURIComponent(configId)}`, {
    method: "DELETE",
  });
}

export async function triggerPodBackup(
  podId: string,
  payload?: { name?: string; description?: string }
): Promise<LiumBackupLog> {
  type RawTriggerResponse = Partial<LiumBackupLog> & {
    backup_log_id?: string;
    backup_id?: string;
    log_id?: string;
  };

  const callTrigger = () =>
    liumFetch<RawTriggerResponse>(
      `/pods/${encodeURIComponent(podId)}/backup`,
      {
        method: "POST",
        body: payload || {},
      }
    );

  let raw: RawTriggerResponse;
  try {
    raw = await callTrigger();
  } catch (err) {
    // Lium requires a BackupConfiguration on the pod before a manual snapshot can run.
    // If none exists yet (e.g. pod was launched with enable_backups=false), create a
    // default /root backup configuration and retry once.
    if (
      err instanceof LiumApiError &&
      err.status === 404 &&
      /backup\s+config/i.test(err.message)
    ) {
      await createBackupConfig({
        pod_id: podId,
        backup_path: "/root",
        backup_frequency_hours: 168,
        retention_days: 7,
      });
      raw = await callTrigger();
    } else {
      throw err;
    }
  }

  const resolvedId =
    raw?.id || raw?.backup_log_id || raw?.backup_id || raw?.log_id || null;
  if (resolvedId) {
    return { ...raw, id: String(resolvedId) } as LiumBackupLog;
  }

  // Fallback: locate the newly created backup log by pod_id + name
  try {
    const logs = await listAllBackupLogs();
    const match = logs.find(
      (l) =>
        l.pod_id === podId &&
        (!payload?.name || l.name === payload.name)
    );
    if (match?.id) return match;
  } catch {
    // Non-fatal; caller falls back to pending-* and list/sync reconciles it
  }

  return raw as LiumBackupLog;
}

export async function listAllBackupLogs(): Promise<LiumBackupLog[]> {
  const data = await liumFetch<
    LiumBackupLog[] | { data?: LiumBackupLog[]; logs?: LiumBackupLog[]; items?: LiumBackupLog[] }
  >("/backup-logs/");
  if (Array.isArray(data)) return data;
  return data.logs || data.items || data.data || [];
}

export async function deleteBackupLog(logId: string): Promise<unknown> {
  return liumFetch(`/backup-logs/${encodeURIComponent(logId)}`, {
    method: "DELETE",
  });
}

export async function restoreBackupToPod(
  podId: string,
  payload: { backup_id: string; restore_path: string }
): Promise<unknown> {
  return liumFetch(`/pods/${encodeURIComponent(podId)}/restore`, {
    method: "POST",
    body: payload,
  });
}
