import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { APPWRITE_CONFIG } from "@/lib/appwrite/config";
import { createAdminAppwrite, requireAdmin } from "@/lib/appwrite/server";
import { handleApiError } from "@/lib/api-error";
import { getOperatorAlertSettings, sendOperatorAlert } from "@/lib/alerts";
import {
  deleteTelegramWebhook,
  getTelegramWebhookInfo,
  registerTelegramWebhook,
} from "@/lib/telegram-bot";
import { runDailyOpsDigest } from "@/lib/workers/daily-digest";

const updateAlertsSchema = z.object({
  masterBalanceAlertThresholdUsd: z.number().min(0).max(100000),
  discordWebhookUrl: z.string().trim().nullable().optional(),
  telegramBotToken: z.string().trim().nullable().optional(),
  telegramChatId: z.string().trim().nullable().optional(),
  alertEmail: z.string().trim().nullable().optional(),
  alertSupportTickets: z.boolean().optional(),
  alertRevenueTopups: z.boolean().optional(),
  alertUserSignups: z.boolean().optional(),
  alertPodFaults: z.boolean().optional(),
  alertDailyDigest: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const settings = await getOperatorAlertSettings();
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = updateAlertsSchema.parse(await req.json());
    const { databases } = createAdminAppwrite();
    const { databaseId, collections } = APPWRITE_CONFIG;

    const payload = {
      key: "alerts_config",
      master_balance_alert_threshold_usd: body.masterBalanceAlertThresholdUsd,
      discord_webhook_url: body.discordWebhookUrl || null,
      telegram_bot_token: body.telegramBotToken || null,
      telegram_chat_id: body.telegramChatId || null,
      alert_email: body.alertEmail || null,
      alert_support_tickets: body.alertSupportTickets ?? true,
      alert_revenue_topups: body.alertRevenueTopups ?? true,
      alert_user_signups: body.alertUserSignups ?? true,
      alert_pod_faults: body.alertPodFaults ?? true,
      alert_daily_digest: body.alertDailyDigest ?? true,
    };

    let doc;
    try {
      doc = await databases.updateDocument(
        databaseId,
        collections.operatorSettings,
        "alerts_config",
        payload
      );
    } catch {
      doc = await databases.createDocument(
        databaseId,
        collections.operatorSettings,
        "alerts_config",
        payload
      );
    }

    return NextResponse.json({ settings: doc });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requireAdmin(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      webhookBaseUrl?: string;
    };

    if (body.action === "daily_digest") {
      const digest = await runDailyOpsDigest({ force: true });
      return NextResponse.json({ sent: true, digest });
    }

    if (
      body.action === "register_telegram_webhook" ||
      body.action === "telegram_webhook_status" ||
      body.action === "delete_telegram_webhook"
    ) {
      const settings = await getOperatorAlertSettings();
      if (!settings?.telegram_bot_token) {
        return NextResponse.json(
          { error: "Save your Telegram Bot Token first." },
          { status: 400 }
        );
      }

      if (body.action === "telegram_webhook_status") {
        const info = await getTelegramWebhookInfo(settings.telegram_bot_token);
        return NextResponse.json({ ok: true, info });
      }

      if (body.action === "delete_telegram_webhook") {
        await deleteTelegramWebhook(settings.telegram_bot_token);
        return NextResponse.json({ ok: true, deleted: true });
      }

      const baseUrl =
        (body.webhookBaseUrl || "").trim() ||
        process.env.NEXT_PUBLIC_APP_URL ||
        "";
      const result = await registerTelegramWebhook(
        settings.telegram_bot_token,
        baseUrl
      );
      return NextResponse.json({ ok: true, ...result });
    }

    await sendOperatorAlert({
      category: "system",
      severity: "info",
      icon: "✅",
      title: "Test Operator Alert",
      message: `Triggered manually by ${admin.email}. Alert pipeline is working!`,
      fields: { Timestamp: new Date().toISOString() },
      force: true,
    });
    return NextResponse.json({ sent: true });
  } catch (err) {
    return handleApiError(err);
  }
}
