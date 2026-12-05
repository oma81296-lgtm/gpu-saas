import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ID, Permission, Query, Role } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  CreditLedgerDoc,
  SupportTicketDoc,
} from "@/lib/appwrite/config";
import { createAdminAppwrite } from "@/lib/appwrite/server";
import { getOperatorAlertSettings } from "@/lib/alerts";
import { BRAND, formatMicroUsd, formatUsd } from "@/lib/brand";
import { getMasterAccount, isLiumConfigured } from "@/lib/lium/client";
import { getCategoryLabel, getStatusMeta } from "@/lib/support";
import {
  escapeTelegramHtml,
  getTelegramWebhookSecret,
  sendTelegramHtml,
} from "@/lib/telegram-bot";

interface TelegramMessage {
  message_id: number;
  text?: string;
  caption?: string;
  chat: { id: number | string };
  from?: {
    id: number;
    first_name?: string;
    last_name?: string;
    username?: string;
  };
  reply_to_message?: {
    message_id: number;
    text?: string;
    caption?: string;
  };
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractTicketIdFromText(text?: string): string | null {
  if (!text) return null;
  const match = text.match(/Ticket(?:\s+ID)?:\s*([a-zA-Z0-9_-]{6,64})/i);
  return match ? match[1].trim() : null;
}

async function postStaffReplyToTicket(params: {
  ticketId: string;
  body: string;
  senderName: string;
}): Promise<{ ok: true; ticket: SupportTicketDoc } | { ok: false; error: string }> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  let ticket: SupportTicketDoc;
  try {
    ticket = (await databases.getDocument(
      databaseId,
      collections.supportTickets,
      params.ticketId
    )) as unknown as SupportTicketDoc;
  } catch {
    return { ok: false, error: `Ticket <code>${escapeTelegramHtml(params.ticketId)}</code> not found.` };
  }

  if (ticket.status === "closed" || ticket.status === "resolved") {
    return {
      ok: false,
      error: `Ticket <code>${escapeTelegramHtml(ticket.$id)}</code> is <b>${ticket.status}</b>. Send <code>/reopen ${escapeTelegramHtml(ticket.$id)}</code> (or reply <code>/reopen</code>) first.`,
    };
  }

  await databases.createDocument(
    databaseId,
    collections.supportMessages,
    ID.unique(),
    {
      ticket_id: ticket.$id,
      sender_id: "telegram:operator",
      sender_name: params.senderName,
      sender_role: "admin",
      body: params.body,
      is_internal_note: false,
      attachments_json: null,
    }
  );

  const now = new Date().toISOString();
  const preview = params.body.replace(/\s+/g, " ").slice(0, 220);

  const updatedTicket = (await databases.updateDocument(
    databaseId,
    collections.supportTickets,
    ticket.$id,
    {
      status: "waiting_on_user",
      last_message_at: now,
      last_message_preview: preview,
      unread_by_user: true,
      unread_by_admin: false,
    }
  )) as unknown as SupportTicketDoc;

  const expiresAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();
  const notifTitle = `Support replied: ${ticket.subject}`.slice(0, 120);
  const notifMessage = preview.slice(0, 240);

  await databases
    .createDocument(
      databaseId,
      collections.notifications,
      ID.unique(),
      {
        title: notifTitle,
        message: notifMessage,
        severity: "success",
        target_user_id: ticket.user_id,
        action_label: "View Ticket",
        action_url: `/tickets?ticket=${encodeURIComponent(ticket.$id)}`,
        active: true,
        dismissible: true,
        expires_at: expiresAt,
        created_by: "telegram:operator",
      },
      [Permission.read(Role.user(ticket.user_id))]
    )
    .catch(() => null);

  return { ok: true, ticket: updatedTicket };
}

async function updateTicketStatus(
  ticketId: string,
  status: "open" | "resolved" | "closed"
): Promise<{ ok: true; ticket: SupportTicketDoc } | { ok: false; error: string }> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;
  try {
    const updated = (await databases.updateDocument(
      databaseId,
      collections.supportTickets,
      ticketId,
      {
        status,
        ...(status === "open" ? { unread_by_admin: false } : {}),
      }
    )) as unknown as SupportTicketDoc;
    return { ok: true, ticket: updated };
  } catch {
    return {
      ok: false,
      error: `Ticket <code>${escapeTelegramHtml(ticketId)}</code> not found.`,
    };
  }
}

async function buildStatsHtml(): Promise<string> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [
    totalUsersRes,
    newUsersRes,
    ledger24hRes,
    activePodsRes,
    ticketsRes,
    masterBalanceUsd,
  ] = await Promise.all([
    databases.listDocuments(databaseId, collections.userProfiles, [Query.limit(1)]),
    databases.listDocuments(databaseId, collections.userProfiles, [
      Query.greaterThanEqual("$createdAt", sinceIso),
      Query.limit(1),
    ]),
    databases.listDocuments(databaseId, collections.creditLedger, [
      Query.greaterThanEqual("$createdAt", sinceIso),
      Query.limit(500),
    ]),
    databases.listDocuments(databaseId, collections.pods, [
      Query.equal("status", ["starting", "running"]),
      Query.limit(1),
    ]),
    databases
      .listDocuments(databaseId, collections.supportTickets, [
        Query.orderDesc("last_message_at"),
        Query.limit(100),
      ])
      .catch(() => ({ documents: [] })),
    isLiumConfigured()
      ? getMasterAccount()
          .then((a) => a.balanceUsd)
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const ledger = ledger24hRes.documents as unknown as CreditLedgerDoc[];
  let topupCount = 0;
  let topupMicro = 0;
  let usageMicro = 0;
  for (const e of ledger) {
    if (e.type === "topup" && e.amount_micro_usd > 0) {
      topupCount++;
      topupMicro += e.amount_micro_usd;
    } else if (e.type === "pod_usage" && e.amount_micro_usd < 0) {
      usageMicro += Math.abs(e.amount_micro_usd);
    }
  }

  const tickets = ticketsRes.documents as unknown as SupportTicketDoc[];
  const openTickets = tickets.filter(
    (t) => t.status !== "resolved" && t.status !== "closed"
  ).length;
  const unreadTickets = tickets.filter((t) => t.unread_by_admin).length;

  const lines = [
    `📊 <b>[${escapeTelegramHtml(BRAND.name)}] Live Ops Stats (24h)</b>`,
    "",
    `• <b>Top-Ups:</b> ${escapeTelegramHtml(formatMicroUsd(topupMicro))} (${topupCount} orders)`,
    `• <b>Compute Billed:</b> ${escapeTelegramHtml(formatMicroUsd(usageMicro))}`,
    `• <b>New Signups:</b> ${newUsersRes.total || 0} (Total: ${totalUsersRes.total || 0})`,
    `• <b>Active Pods:</b> ${activePodsRes.total || 0}`,
    `• <b>Open Tickets:</b> ${openTickets} (${unreadTickets} unread)`,
  ];
  if (masterBalanceUsd !== null) {
    lines.push(`• <b>Master Lium Balance:</b> ${escapeTelegramHtml(formatUsd(masterBalanceUsd))}`);
  }
  return lines.join("\n");
}

async function buildBalanceHtml(thresholdUsd: number): Promise<string> {
  if (!isLiumConfigured()) {
    return `⚠️ Lium API key is not configured on this server.`;
  }
  try {
    const master = await getMasterAccount();
    const low = master.balanceUsd < thresholdUsd;
    return [
      `${low ? "🚨" : "💳"} <b>[${escapeTelegramHtml(BRAND.name)}] Master Lium Balance</b>`,
      "",
      `• <b>Balance:</b> ${escapeTelegramHtml(formatUsd(master.balanceUsd))}`,
      `• <b>Alert Threshold:</b> ${escapeTelegramHtml(formatUsd(thresholdUsd))}`,
      `• <b>Status:</b> ${low ? "LOW — Top up soon" : "Healthy"}`,
    ].join("\n");
  } catch (err) {
    return `❌ Failed to fetch Lium balance: ${escapeTelegramHtml(
      err instanceof Error ? err.message : "Unknown error"
    )}`;
  }
}

async function buildTicketsHtml(): Promise<string> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  const res = await databases.listDocuments(
    databaseId,
    collections.supportTickets,
    [Query.orderDesc("last_message_at"), Query.limit(30)]
  );
  const all = res.documents as unknown as SupportTicketDoc[];
  const open = all
    .filter((t) => t.status !== "resolved" && t.status !== "closed")
    .slice(0, 10);

  if (open.length === 0) {
    return `✅ <b>No open support tickets right now!</b>`;
  }

  const rows = open.map((t) => {
    const unread = t.unread_by_admin ? "🟣 " : "";
    const statusLabel = getStatusMeta(t.status).label;
    return [
      `${unread}<b>${escapeTelegramHtml(t.subject)}</b>`,
      `  • ID: <code>${escapeTelegramHtml(t.$id)}</code>`,
      `  • ${escapeTelegramHtml(t.user_email || t.user_id)} · ${escapeTelegramHtml(getCategoryLabel(t.category))} · ${escapeTelegramHtml(statusLabel)}`,
    ].join("\n");
  });

  return [
    `🎫 <b>Open Support Tickets (${open.length})</b>`,
    "",
    ...rows,
    "",
    `<i>Reply with</i> <code>/reply &lt;id&gt; &lt;message&gt;</code> <i>or swipe-reply to any ticket alert.</i>`,
  ].join("\n");
}

function buildHelpHtml(): string {
  return [
    `🤖 <b>[${escapeTelegramHtml(BRAND.name)}] Telegram Ops Bot</b>`,
    "",
    `<b>Commands:</b>`,
    `• <code>/stats</code> — Live 24h revenue, signups, pods & tickets`,
    `• <code>/balance</code> — Check master Lium balance`,
    `• <code>/tickets</code> — List open support tickets`,
    `• <code>/reply &lt;ticketId&gt; &lt;message&gt;</code> — Send a staff reply`,
    `• <code>/resolve &lt;ticketId&gt;</code> — Mark ticket resolved`,
    `• <code>/close &lt;ticketId&gt;</code> — Close ticket`,
    `• <code>/reopen &lt;ticketId&gt;</code> — Reopen ticket`,
    "",
    `<b>Quick Ticket Reply:</b>`,
    `Swipe-reply directly to any 🎫 <b>Support Ticket</b> alert message to post a live reply into the customer's chat (or reply <code>/resolve</code>, <code>/close</code>, or <code>/reopen</code>).`,
  ].join("\n");
}

export async function POST(req: NextRequest) {
  try {
    const settings = await getOperatorAlertSettings();
    if (!settings?.telegram_bot_token || !settings?.telegram_chat_id) {
      return NextResponse.json({ ok: true, ignored: "telegram_not_configured" });
    }

    const botToken = settings.telegram_bot_token;
    const allowedChatId = String(settings.telegram_chat_id).trim();

    // Verify Telegram webhook secret header
    const receivedSecret =
      req.headers.get("x-telegram-bot-api-secret-token") || "";
    const expectedSecret = getTelegramWebhookSecret(botToken);
    if (!receivedSecret || !safeEqual(receivedSecret, expectedSecret)) {
      return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
    }

    const update = (await req.json()) as TelegramUpdate;
    const msg = update.message;
    if (!msg) {
      return NextResponse.json({ ok: true });
    }

    // Strict chat ID authorization — only respond to configured operator chat
    if (String(msg.chat.id) !== allowedChatId) {
      return NextResponse.json({ ok: true, ignored: "unauthorized_chat" });
    }

    const text = (msg.text || msg.caption || "").trim();
    if (!text) {
      return NextResponse.json({ ok: true });
    }

    const senderName =
      [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") ||
      "Support Team";

    // 1. Handle direct swipe-reply to a Ticket Alert message
    const repliedTicketId = extractTicketIdFromText(
      msg.reply_to_message?.text || msg.reply_to_message?.caption
    );

    if (repliedTicketId) {
      const cmd = text.toLowerCase();
      if (cmd === "/close" || cmd === "/resolve" || cmd === "/reopen") {
        const nextStatus =
          cmd === "/close"
            ? "closed"
            : cmd === "/resolve"
              ? "resolved"
              : "open";
        const res = await updateTicketStatus(repliedTicketId, nextStatus);
        await sendTelegramHtml(
          botToken,
          allowedChatId,
          res.ok
            ? `✅ Ticket <code>${escapeTelegramHtml(res.ticket.$id)}</code> marked <b>${nextStatus}</b>.`
            : `❌ ${res.error}`,
          msg.message_id
        );
        return NextResponse.json({ ok: true });
      }

      if (!text.startsWith("/")) {
        const res = await postStaffReplyToTicket({
          ticketId: repliedTicketId,
          body: text,
          senderName,
        });
        await sendTelegramHtml(
          botToken,
          allowedChatId,
          res.ok
            ? `✅ Reply delivered live to <b>${escapeTelegramHtml(res.ticket.user_email || res.ticket.user_id)}</b> on ticket <code>${escapeTelegramHtml(res.ticket.$id)}</code>.`
            : `❌ ${res.error}`,
          msg.message_id
        );
        return NextResponse.json({ ok: true });
      }
    }

    // 2. Handle slash commands (strip optional @botusername suffix)
    const parts = text.split(/\s+/);
    const command = parts[0].split("@")[0].toLowerCase();

    if (command === "/start" || command === "/help") {
      await sendTelegramHtml(botToken, allowedChatId, buildHelpHtml(), msg.message_id);
      return NextResponse.json({ ok: true });
    }

    if (command === "/stats") {
      const html = await buildStatsHtml();
      await sendTelegramHtml(botToken, allowedChatId, html, msg.message_id);
      return NextResponse.json({ ok: true });
    }

    if (command === "/balance") {
      const html = await buildBalanceHtml(
        settings.master_balance_alert_threshold_usd ?? 100
      );
      await sendTelegramHtml(botToken, allowedChatId, html, msg.message_id);
      return NextResponse.json({ ok: true });
    }

    if (command === "/tickets") {
      const html = await buildTicketsHtml();
      await sendTelegramHtml(botToken, allowedChatId, html, msg.message_id);
      return NextResponse.json({ ok: true });
    }

    if (command === "/reply") {
      const ticketId = parts[1];
      const replyBody = text.replace(/^\/reply(?:@\S+)?\s+\S+\s*/i, "").trim();
      if (!ticketId || !replyBody) {
        await sendTelegramHtml(
          botToken,
          allowedChatId,
          `Usage: <code>/reply &lt;ticketId&gt; &lt;message&gt;</code>`,
          msg.message_id
        );
        return NextResponse.json({ ok: true });
      }
      const res = await postStaffReplyToTicket({
        ticketId,
        body: replyBody,
        senderName,
      });
      await sendTelegramHtml(
        botToken,
        allowedChatId,
        res.ok
          ? `✅ Reply delivered live to <b>${escapeTelegramHtml(res.ticket.user_email || res.ticket.user_id)}</b> on ticket <code>${escapeTelegramHtml(res.ticket.$id)}</code>.`
          : `❌ ${res.error}`,
        msg.message_id
      );
      return NextResponse.json({ ok: true });
    }

    if (command === "/close" || command === "/resolve" || command === "/reopen") {
      const ticketId = parts[1];
      if (!ticketId) {
        await sendTelegramHtml(
          botToken,
          allowedChatId,
          `Usage: <code>${escapeTelegramHtml(command)} &lt;ticketId&gt;</code>`,
          msg.message_id
        );
        return NextResponse.json({ ok: true });
      }
      const nextStatus =
        command === "/close"
          ? "closed"
          : command === "/resolve"
            ? "resolved"
            : "open";
      const res = await updateTicketStatus(ticketId, nextStatus);
      await sendTelegramHtml(
        botToken,
        allowedChatId,
        res.ok
          ? `✅ Ticket <code>${escapeTelegramHtml(res.ticket.$id)}</code> marked <b>${nextStatus}</b>.`
          : `❌ ${res.error}`,
        msg.message_id
      );
      return NextResponse.json({ ok: true });
    }

    // Unknown non-reply message
    await sendTelegramHtml(
      botToken,
      allowedChatId,
      `Tip: Swipe-reply to a ticket alert to answer a user, or send <code>/help</code> to see commands.`,
      msg.message_id
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[webhooks:telegram]", err);
    return NextResponse.json({ ok: true });
  }
}
