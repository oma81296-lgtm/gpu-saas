/**
 * Appwrite Function: reconcile-and-alert
 * Recommended schedule: 0 * * * * (every hour)
 * Required Function Env Vars:
 *   APP_BASE_URL (e.g. https://voltgpu.yourdomain.com)
 *   INTERNAL_CRON_SECRET (matches Next.js INTERNAL_CRON_SECRET)
 */
export default async ({ res, log, error }) => {
  const baseUrl = (process.env.APP_BASE_URL || "").replace(/\/$/, "");
  const secret = process.env.INTERNAL_CRON_SECRET || "";

  if (!baseUrl || !secret) {
    error("Missing APP_BASE_URL or INTERNAL_CRON_SECRET");
    return res.json({ ok: false, error: "Misconfigured function env" }, 500);
  }

  try {
    const response = await fetch(`${baseUrl}/api/internal/reconcile`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(25_000),
    });
    const rawText = await response.text();
    let body;
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      body = { ok: false, status: response.status, raw: rawText.slice(0, 300) };
    }

    if (!response.ok) {
      error(`Reconcile cycle failed (${response.status}): ${JSON.stringify(body)}`);
    } else {
      log(`Reconcile cycle (${response.status}): ${JSON.stringify(body)}`);
    }
    return res.json(body, response.status);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    error(`Reconcile cycle request error: ${message}`);
    return res.json({ ok: false, error: message }, 502);
  }
};
