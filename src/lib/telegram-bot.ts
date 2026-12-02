import crypto from "node:crypto";

export const TELEGRAM_BOT_COMMANDS = [
  { command: "stats", description: "24h revenue, signups, pods & tickets summary" },
  { command: "balance", description: "Check master Lium wholesale balance" },
  { command: "tickets", description: "List open support tickets" },
  { command: "reply", description: "Reply to a ticket: /reply <id> <message>" },
  { command: "resolve", description: "Resolve a ticket: /resolve <id>" },
  { command: "close", description: "Close a ticket: /close <id>" },
  { command: "reopen", description: "Reopen a ticket: /reopen <id>" },
  { command: "help", description: "Show available operator commands" },
];

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Deterministic secret token derived from the bot token so Telegram can sign
 * webhook deliveries via X-Telegram-Bot-Api-Secret-Token without extra env vars.
 */
export function getTelegramWebhookSecret(botToken: string): string {
  return crypto
    .createHmac("sha256", botToken)
    .update("voltgpu-telegram-webhook-v1")
    .digest("hex")
    .slice(0, 48);
}

export async function sendTelegramHtml(
  botToken: string,
  chatId: string | number,
  html: string,
  replyToMessageId?: number
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: html,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...(replyToMessageId
            ? { reply_parameters: { message_id: replyToMessageId } }
            : {}),
        }),
      }
    );
    return res.ok;
  } catch (err) {
    console.error("[telegram:send]", err);
    return false;
  }
}

export async function registerTelegramWebhook(
  botToken: string,
  baseUrl: string
): Promise<{ webhookUrl: string; description?: string }> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  if (!cleanBase.startsWith("https://")) {
    throw new Error(
      "Telegram webhooks require an HTTPS URL (e.g. https://yourdomain.com or an ngrok/Cloudflare tunnel URL)."
    );
  }

  const webhookUrl = `${cleanBase}/api/webhooks/telegram`;
  const secretToken = getTelegramWebhookSecret(botToken);

  const [hookRes] = await Promise.all([
    fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secretToken,
        allowed_updates: ["message"],
        drop_pending_updates: false,
      }),
    }),
    // Register slash commands menu in Telegram UI
    fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS }),
    }).catch(() => null),
  ]);

  const data = (await hookRes.json()) as {
    ok?: boolean;
    description?: string;
  };
  if (!hookRes.ok || !data.ok) {
    throw new Error(data.description || "Failed to register Telegram webhook");
  }

  return { webhookUrl, description: data.description };
}

export async function getTelegramWebhookInfo(botToken: string): Promise<{
  url: string;
  pendingUpdateCount: number;
  lastErrorMessage?: string;
}> {
  const res = await fetch(
    `https://api.telegram.org/bot${botToken}/getWebhookInfo`
  );
  const data = (await res.json()) as {
    ok?: boolean;
    description?: string;
    result?: {
      url?: string;
      pending_update_count?: number;
      last_error_message?: string;
    };
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.description || "Failed to fetch Telegram webhook info");
  }
  return {
    url: data.result?.url || "",
    pendingUpdateCount: data.result?.pending_update_count || 0,
    lastErrorMessage: data.result?.last_error_message,
  };
}

export async function deleteTelegramWebhook(botToken: string): Promise<void> {
  const res = await fetch(
    `https://api.telegram.org/bot${botToken}/deleteWebhook`,
    { method: "POST" }
  );
  const data = (await res.json()) as { ok?: boolean; description?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.description || "Failed to delete Telegram webhook");
  }
}
