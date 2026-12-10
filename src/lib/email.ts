import { Resend } from "resend";
import { BRAND } from "@/lib/brand";

const DEFAULT_FROM_EMAIL = `${BRAND.name} <noreply@voltgpu.cloud>`;

let cachedResend: Resend | null = null;
let cachedApiKey: string | null = null;

function getResendApiKey(): string {
  return (process.env.RESEND_API_KEY || "").trim();
}

export function isResendConfigured(): boolean {
  const key = getResendApiKey();
  return Boolean(key && key !== "re_your_resend_api_key_here");
}

function getResendClient(): Resend | null {
  if (!isResendConfigured()) return null;
  const key = getResendApiKey();
  if (!cachedResend || cachedApiKey !== key) {
    cachedResend = new Resend(key);
    cachedApiKey = key;
  }
  return cachedResend;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface SendWelcomeEmailParams {
  to: string;
  name?: string;
}

export async function sendWelcomeEmail({
  to,
  name,
}: SendWelcomeEmailParams): Promise<{ sent: boolean; id?: string; error?: string }> {
  const recipient = to.trim();
  if (!recipient) {
    return { sent: false, error: "Missing recipient email" };
  }

  const resend = getResendClient();
  if (!resend) {
    console.warn("[email:welcome] RESEND_API_KEY not configured — skipping welcome email");
    return { sent: false, error: "RESEND_API_KEY not configured" };
  }

  const from = (process.env.RESEND_FROM_EMAIL || DEFAULT_FROM_EMAIL).trim();
  const baseUrl = BRAND.appUrl.replace(/\/$/, "");
  const displayName = (name || "").trim();
  const greeting = displayName ? `Hi ${escapeHtml(displayName)},` : "Hi there,";
  const plainGreeting = displayName ? `Hi ${displayName},` : "Hi there,";

  const browseUrl = `${baseUrl}/browse`;
  const billingUrl = `${baseUrl}/billing`;
  const docsUrl = `${baseUrl}/docs`;

  const subject = `Welcome to ${BRAND.name} — Your GPU Cloud Account is Ready`;

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#09090b;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#18181b;border:1px solid #27272a;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 20px;border-bottom:1px solid #27272a;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="width:28px;height:28px;border-radius:7px;background-color:#052e16;border:1px solid #10b981;text-align:center;vertical-align:middle;font-size:14px;font-weight:800;color:#34d399;line-height:28px;">
                      V
                    </td>
                    <td style="padding-left:10px;vertical-align:middle;">
                      <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">${escapeHtml(BRAND.name)}</span>
                    </td>
                  </tr>
                </table>
                <p style="margin:8px 0 0;font-size:13px;color:#a1a1aa;">${escapeHtml(BRAND.tagline)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                <h1 style="margin:0 0 12px;font-size:22px;font-weight:600;color:#ffffff;">Welcome aboard!</h1>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#d4d4d8;">${greeting}</p>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#d4d4d8;">
                  Your ${escapeHtml(BRAND.name)} account is active. You can now deploy dedicated Secure-tier NVIDIA H100, H200, B200, and RTX 4090/5090 GPU pods with one-click AI templates and per-second billing.
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 24px;background-color:#09090b;border:1px solid #27272a;border-radius:8px;">
                  <tr>
                    <td style="padding:16px 20px;font-size:14px;line-height:1.7;color:#d4d4d8;">
                      <strong style="color:#ffffff;">Quick start:</strong><br />
                      1. Top up prepaid credits in <a href="${billingUrl}" style="color:#34d399;text-decoration:none;">Billing</a><br />
                      2. Pick a GPU &amp; template on <a href="${browseUrl}" style="color:#34d399;text-decoration:none;">Browse GPUs</a><br />
                      3. Connect via SSH, Web Console, or our <a href="${docsUrl}/mcp/setup" style="color:#34d399;text-decoration:none;">Remote MCP server</a>
                    </td>
                  </tr>
                </table>

                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                  <tr>
                    <td style="border-radius:8px;background-color:#10b981;">
                      <a href="${browseUrl}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#052e16;text-decoration:none;">
                        Launch Your First GPU Pod →
                      </a>
                    </td>
                  </tr>
                </table>

                <p style="margin:0;font-size:13px;line-height:1.6;color:#a1a1aa;">
                  Need help? Read the <a href="${docsUrl}" style="color:#e4e4e7;text-decoration:underline;">documentation</a> or open a ticket anytime from your dashboard.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;border-top:1px solid #27272a;font-size:12px;color:#71717a;">
                Sent by ${escapeHtml(BRAND.name)} · <a href="${baseUrl}" style="color:#71717a;text-decoration:none;">${escapeHtml(baseUrl.replace(/^https?:\/\//, ""))}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    plainGreeting,
    "",
    `Welcome to ${BRAND.name}! Your account is now active.`,
    "",
    "Quick start:",
    `1. Top up prepaid credits: ${billingUrl}`,
    `2. Deploy a Secure-tier NVIDIA GPU pod: ${browseUrl}`,
    `3. Read the docs & MCP setup guide: ${docsUrl}`,
    "",
    `— The ${BRAND.name} Team`,
  ].join("\n");

  try {
    const { data, error } = await resend.emails.send({
      from,
      to: [recipient],
      subject,
      html,
      text,
    });

    if (error) {
      console.error("[email:welcome] Resend API error:", error);
      return { sent: false, error: error.message };
    }

    return { sent: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown email error";
    console.error("[email:welcome] Failed to send welcome email:", message);
    return { sent: false, error: message };
  }
}

export interface SendNegativeBalanceVolumeEmailParams {
  to: string;
  name?: string;
  balanceUsd: number;
  volumeNames: string[];
  deleted: boolean;
  hoursUntilDeletion?: number;
}

export async function sendNegativeBalanceVolumeEmail({
  to,
  name,
  balanceUsd,
  volumeNames,
  deleted,
  hoursUntilDeletion,
}: SendNegativeBalanceVolumeEmailParams): Promise<{
  sent: boolean;
  id?: string;
  error?: string;
}> {
  const recipient = to.trim();
  if (!recipient) {
    return { sent: false, error: "Missing recipient email" };
  }

  const resend = getResendClient();
  if (!resend) {
    return { sent: false, error: "RESEND_API_KEY not configured" };
  }

  const from = (process.env.RESEND_FROM_EMAIL || DEFAULT_FROM_EMAIL).trim();
  const baseUrl = BRAND.appUrl.replace(/\/$/, "");
  const billingUrl = `${baseUrl}/billing`;
  const volumesUrl = `${baseUrl}/volumes`;
  const displayName = (name || "").trim();
  const greeting = displayName ? `Hi ${escapeHtml(displayName)},` : "Hi there,";
  const formattedBal =
    balanceUsd < 0
      ? `-$${Math.abs(balanceUsd).toFixed(2)}`
      : `$${balanceUsd.toFixed(2)}`;
  const volList = volumeNames.join(", ");

  const subject = deleted
    ? `${BRAND.name}: Persistent Volumes Deleted Due to Negative Balance`
    : `${BRAND.name}: Action Required — Negative Balance on Persistent Volumes (${formattedBal})`;

  const bodyLine = deleted
    ? `Your ${BRAND.name} balance remained at or below -$5.00 for over 48 hours. To prevent further charges, the following persistent volume(s) have been deleted: ${volList}.`
    : hoursUntilDeletion !== undefined
      ? `Your ${BRAND.name} balance is ${formattedBal} (at or below -$5.00). Your persistent volume(s) (${volList}) continue to accrue storage charges and will be automatically deleted in approximately ${Math.max(1, Math.ceil(hoursUntilDeletion))} hour(s) unless you top up.`
      : `Your ${BRAND.name} balance is ${formattedBal}. Your persistent volume(s) (${volList}) continue to accrue storage charges even while detached. If your balance reaches -$5.00 and remains there for 48 hours, your volumes will be automatically deleted.`;

  const html = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
  <body style="margin:0;padding:0;background-color:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#09090b;padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#18181b;border:1px solid #27272a;border-radius:12px;overflow:hidden;">
          <tr><td style="padding:24px 32px;border-bottom:1px solid #27272a;">
            <strong style="font-size:18px;color:#ffffff;">${escapeHtml(BRAND.name)}</strong>
          </td></tr>
          <tr><td style="padding:28px 32px;">
            <p style="margin:0 0 14px;font-size:15px;color:#d4d4d8;">${greeting}</p>
            <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#d4d4d8;">${escapeHtml(bodyLine)}</p>
            <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 20px;">
              <tr><td style="border-radius:8px;background-color:#10b981;">
                <a href="${billingUrl}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:#052e16;text-decoration:none;">
                  Top Up Credits →
                </a>
              </td></tr>
            </table>
            <p style="margin:0;font-size:13px;color:#a1a1aa;">
              Manage your storage anytime on <a href="${volumesUrl}" style="color:#34d399;text-decoration:none;">Persistent Volumes</a>.
            </p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  const text = [
    displayName ? `Hi ${displayName},` : "Hi there,",
    "",
    bodyLine,
    "",
    `Top up credits: ${billingUrl}`,
    `Manage volumes: ${volumesUrl}`,
    "",
    `— The ${BRAND.name} Team`,
  ].join("\n");

  try {
    const { data, error } = await resend.emails.send({
      from,
      to: [recipient],
      subject,
      html,
      text,
    });
    if (error) {
      console.error("[email:volume-negative] Resend API error:", error);
      return { sent: false, error: error.message };
    }
    return { sent: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown email error";
    console.error("[email:volume-negative] Failed:", message);
    return { sent: false, error: message };
  }
}
