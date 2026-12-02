import { APPWRITE_CONFIG, OperatorSettingsDoc } from "./appwrite/config";
import { createAdminAppwrite, isAppwriteServerConfigured } from "./appwrite/server";
import { BRAND } from "./brand";

export type AlertCategory =
  | "support"
  | "revenue"
  | "signup"
  | "pod_fault"
  | "daily_digest"
  | "system";

export interface AlertPayload {
  category?: AlertCategory;
  severity: "info" | "warning" | "critical";
  title: string;
  subtitle?: string;
  /** Optional heading label for `subtitle` when `fieldsFirst` is true. */
  subtitleLabel?: string;
  message: string;
  fields?: Record<string, string | number>;
  /** When true, renders fields (metadata) first, then subtitle (title), then formatted message body. */
  fieldsFirst?: boolean;
  /** Optional custom leading icon/emoji */
  icon?: string;
  /** Bypass category toggle (e.g. manual test or manual digest trigger) */
  force?: boolean;
}

function isCategoryEnabled(
  settings: OperatorSettingsDoc,
  category?: AlertCategory
): boolean {
  if (!category || category === "system") return true;
  switch (category) {
    case "support":
      return settings.alert_support_tickets !== false;
    case "revenue":
      return settings.alert_revenue_topups !== false;
    case "signup":
      return settings.alert_user_signups !== false;
    case "pod_fault":
      return settings.alert_pod_faults !== false;
    case "daily_digest":
      return settings.alert_daily_digest !== false;
    default:
      return true;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function getOperatorAlertSettings(): Promise<OperatorSettingsDoc | null> {
  if (!isAppwriteServerConfigured()) return null;
  try {
    const { databases } = createAdminAppwrite();
    const doc = await databases.getDocument(
      APPWRITE_CONFIG.databaseId,
      APPWRITE_CONFIG.collections.operatorSettings,
      "alerts_config"
    );
    return doc as unknown as OperatorSettingsDoc;
  } catch {
    return null;
  }
}

export async function sendOperatorAlert(payload: AlertPayload): Promise<void> {
  const settings = await getOperatorAlertSettings();
  if (!settings) return;
  if (!payload.force && !isCategoryEnabled(settings, payload.category)) return;

  const emoji =
    payload.icon ||
    (payload.severity === "critical"
      ? "🚨"
      : payload.severity === "warning"
        ? "⚠️"
        : "ℹ️");

  const entries = payload.fields ? Object.entries(payload.fields) : [];

  // Build Discord Markdown message
  const discordFieldLines = entries
    .map(([k, v]) => `• **${k}:** ${k.toLowerCase().includes("id") ? `\`${v}\`` : v}`)
    .join("\n");
  const discordQuotedMsg = payload.message
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

  const subtitleHeading =
    payload.subtitleLabel ||
    (payload.category === "support" ? "Ticket Title" : "Summary");

  const discordText = payload.fieldsFirst
    ? [
        `${emoji} **[${BRAND.name}] ${payload.title}**`,
        discordFieldLines ? `\n${discordFieldLines}` : "",
        payload.subtitle ? `\n───────────────\n📌 **${subtitleHeading}**\n${payload.subtitle}` : "",
        `\n📝 **Details**\n${discordQuotedMsg}`,
      ]
        .filter(Boolean)
        .join("\n")
    : `${emoji} **[${BRAND.name}] ${payload.title}**\n${payload.message}${discordFieldLines ? `\n${discordFieldLines}` : ""}`;

  // Build Telegram HTML message
  const tgFieldLines = entries
    .map(([k, v]) => {
      const val = escapeHtml(String(v));
      const formattedVal = k.toLowerCase().includes("id") ? `<code>${val}</code>` : val;
      return `• <b>${escapeHtml(k)}:</b> ${formattedVal}`;
    })
    .join("\n");

  const tgText = payload.fieldsFirst
    ? [
        `${emoji} <b>[${escapeHtml(BRAND.name)}] ${escapeHtml(payload.title)}</b>`,
        tgFieldLines ? `\n${tgFieldLines}` : "",
        payload.subtitle
          ? `\n━━━━━━━━━━━━━━━\n📌 <b>${escapeHtml(subtitleHeading)}</b>\n${escapeHtml(payload.subtitle)}`
          : "",
        `\n📝 <b>Details</b>\n<blockquote>${escapeHtml(payload.message)}</blockquote>`,
      ]
        .filter(Boolean)
        .join("\n")
    : `${emoji} <b>[${escapeHtml(BRAND.name)}] ${escapeHtml(payload.title)}</b>\n${escapeHtml(payload.message)}${tgFieldLines ? `\n\n${tgFieldLines}` : ""}`;

  const tasks: Promise<unknown>[] = [];

  if (settings.discord_webhook_url) {
    tasks.push(
      fetch(settings.discord_webhook_url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: discordText,
        }),
      }).catch((err) => console.error("[alert:discord]", err))
    );
  }

  if (settings.telegram_bot_token && settings.telegram_chat_id) {
    tasks.push(
      fetch(
        `https://api.telegram.org/bot${settings.telegram_bot_token}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: settings.telegram_chat_id,
            text: tgText,
            parse_mode: "HTML",
            disable_web_page_preview: true,
          }),
        }
      ).catch((err) => console.error("[alert:telegram]", err))
    );
  }

  await Promise.allSettled(tasks);
}
