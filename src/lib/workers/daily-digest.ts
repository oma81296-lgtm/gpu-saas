import { Query } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  CreditLedgerDoc,
  SupportTicketDoc,
} from "../appwrite/config";
import { createAdminAppwrite } from "../appwrite/server";
import { sendOperatorAlert } from "../alerts";
import { formatMicroUsd, formatUsd } from "../brand";
import { getMasterAccount, isLiumConfigured } from "../lium/client";

export interface DailyDigestResult {
  windowHours: number;
  newUsers24h: number;
  totalUsers: number;
  topupCount24h: number;
  topupRevenueMicroUsd24h: number;
  retailUsageMicroUsd24h: number;
  activePods: number;
  faultCloses24h: number;
  openTickets: number;
  unreadTickets: number;
  masterBalanceUsd: number | null;
}

export async function runDailyOpsDigest(options?: {
  force?: boolean;
}): Promise<DailyDigestResult> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [
    totalUsersRes,
    newUsersRes,
    ledger24hRes,
    activePodsRes,
    faultPodsRes,
    ticketsRes,
    masterBalanceUsd,
  ] = await Promise.all([
    databases.listDocuments(databaseId, collections.userProfiles, [
      Query.limit(1),
    ]),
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
    databases.listDocuments(databaseId, collections.pods, [
      Query.equal("status", "fault_closed"),
      Query.greaterThanEqual("stopped_at", sinceIso),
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
          .then((b) => b.balanceUsd)
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const ledgerDocs = ledger24hRes.documents as unknown as CreditLedgerDoc[];
  let topupCount24h = 0;
  let topupRevenueMicroUsd24h = 0;
  let retailUsageMicroUsd24h = 0;

  for (const entry of ledgerDocs) {
    if (entry.type === "topup" && entry.amount_micro_usd > 0) {
      topupCount24h++;
      topupRevenueMicroUsd24h += entry.amount_micro_usd;
    } else if (entry.type === "pod_usage" && entry.amount_micro_usd < 0) {
      retailUsageMicroUsd24h += Math.abs(entry.amount_micro_usd);
    }
  }

  const tickets = ticketsRes.documents as unknown as SupportTicketDoc[];
  const openTickets = tickets.filter(
    (t) => t.status !== "resolved" && t.status !== "closed"
  ).length;
  const unreadTickets = tickets.filter((t) => t.unread_by_admin).length;

  const result: DailyDigestResult = {
    windowHours: 24,
    newUsers24h: newUsersRes.total || 0,
    totalUsers: totalUsersRes.total || 0,
    topupCount24h,
    topupRevenueMicroUsd24h,
    retailUsageMicroUsd24h,
    activePods: activePodsRes.total || 0,
    faultCloses24h: faultPodsRes.total || 0,
    openTickets,
    unreadTickets,
    masterBalanceUsd,
  };

  const fields: Record<string, string | number> = {
    "24h Top-Ups": `${formatMicroUsd(topupRevenueMicroUsd24h)} (${topupCount24h} orders)`,
    "24h Compute Billed": formatMicroUsd(retailUsageMicroUsd24h),
    "New Signups (24h)": `${result.newUsers24h} (Total: ${result.totalUsers})`,
    "Active Pods": result.activePods,
    "Provider Faults (24h)": result.faultCloses24h,
    "Open Tickets": `${openTickets} (${unreadTickets} unread)`,
  };
  if (masterBalanceUsd !== null) {
    fields["Master Lium Balance"] = formatUsd(masterBalanceUsd);
  }

  const dateStr = new Date().toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  await sendOperatorAlert({
    category: "daily_digest",
    severity: result.faultCloses24h > 0 || unreadTickets > 0 ? "warning" : "info",
    icon: "📊",
    title: "Daily Ops Digest",
    subtitle: `Last 24 Hours — ${dateStr}`,
    message:
      unreadTickets > 0
        ? `You have ${unreadTickets} unread support ticket(s) waiting in /admin.`
        : "All systems operational. No unread support tickets.",
    fields,
    fieldsFirst: true,
    force: options?.force,
  });

  return result;
}
