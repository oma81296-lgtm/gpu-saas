import { ID, Query } from "node-appwrite";
import {
  APPWRITE_CONFIG,
  CreditLedgerDoc,
  UserProfileDoc,
  VolumeDoc,
} from "../appwrite/config";
import { createAdminAppwrite } from "../appwrite/server";
import { getOperatorAlertSettings, sendOperatorAlert } from "../alerts";
import { formatMicroUsd, usdToMicroUsd } from "../brand";
import { sendNegativeBalanceVolumeEmail } from "../email";
import { applyLedgerTransaction, reconcileUserBalances } from "../ledger";
import {
  deleteLiumVolume,
  getLiumVolumeCosts,
  getMasterAccount,
  getPartnerRentals,
  LiumApiError,
} from "../lium/client";
import { getActivePricingRules, getStorageMarkupPercent } from "../pricing";

const VOLUME_SETTLEMENT_LOOKBACK_DAYS = 4; // Lium settles AWS egress ~2 days later; scan D-4..D-1
const VOLUME_DELTA_EPSILON_MICRO_USD = 100; // Ignore <$0.0001 rounding jitter
const VOLUME_DELETION_BALANCE_MICRO_USD = -5_000_000; // -$5.00 (matches Lium policy)
const VOLUME_DELETION_GRACE_MS = 48 * 3600 * 1000; // 48 hours after reaching -$5.00
const VOLUME_WARN_COOLDOWN_MS = 24 * 3600 * 1000; // Warn at most once every 24h

async function listAllVolumes(
  databases: ReturnType<typeof createAdminAppwrite>["databases"]
): Promise<VolumeDoc[]> {
  const { databaseId, collections } = APPWRITE_CONFIG;
  const all: VolumeDoc[] = [];
  let cursor: string | undefined;

  while (true) {
    const queries = [Query.limit(100), Query.orderAsc("$id")];
    if (cursor) queries.push(Query.cursorAfter(cursor));

    const res = await databases.listDocuments(
      databaseId,
      collections.volumes,
      queries
    );
    const batch = res.documents as unknown as VolumeDoc[];
    if (batch.length === 0) break;

    all.push(...batch);
    if (batch.length < 100) break;
    cursor = batch[batch.length - 1].$id;
  }

  return all;
}

/**
 * Finds how long the user's balance has continuously stayed at or below
 * `thresholdMicroUsd` using the authoritative credit_ledger history.
 * Returns the timestamp (ms) when the continuous breach began, or null if not breached.
 */
async function findContinuousBreachStartMs(
  databases: ReturnType<typeof createAdminAppwrite>["databases"],
  userId: string,
  thresholdMicroUsd: number
): Promise<number | null> {
  const { databaseId, collections } = APPWRITE_CONFIG;
  const ledgerRes = await databases.listDocuments(
    databaseId,
    collections.creditLedger,
    [
      Query.equal("user_id", userId),
      Query.orderDesc("$createdAt"),
      Query.limit(100),
    ]
  );

  const entries = ledgerRes.documents as unknown as CreditLedgerDoc[];
  let breachStartMs: number | null = null;

  for (const entry of entries) {
    const balAfter = Number(entry.balance_after_micro_usd ?? 0);
    if (balAfter <= thresholdMicroUsd) {
      const ts = Date.parse(entry.$createdAt);
      if (Number.isFinite(ts)) {
        breachStartMs = ts;
      }
    } else {
      break;
    }
  }

  return breachStartMs;
}

export async function runReconciliationCycle() {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  const today = new Date().toISOString().slice(0, 10);
  const windowStart = `${today}T00:00:00.000Z`;
  const windowEnd = new Date().toISOString();

  const [master, rentals, usageRes, alertSettings] = await Promise.all([
    getMasterAccount(),
    getPartnerRentals({ since: today, until: today, groupBy: "customer_ref" }),
    databases.listDocuments(databaseId, collections.creditLedger, [
      Query.equal("type", "pod_usage"),
      Query.greaterThanEqual("$createdAt", windowStart),
      Query.limit(500),
    ]),
    getOperatorAlertSettings(),
  ]);

  const liumUsdBilled = rentals.rows.reduce((s, r) => s + r.usd_billed, 0);
  const faultClosesCount = rentals.rows.reduce((s, r) => s + r.fault_closes, 0);

  // Exclude persistent volume entries (`vol_*`) from pod compute revenue so
  // platformUsdBilled matches Lium's pod-only getPartnerRentals wholesale figure.
  const podUsageDocs = (usageRes.documents as unknown as CreditLedgerDoc[]).filter(
    (doc) => !(doc.reference_id || "").startsWith("vol_")
  );
  const platformUsdBilled =
    podUsageDocs.reduce(
      (s, doc) => s + Math.abs(Number(doc.amount_micro_usd || 0)),
      0
    ) / 1_000_000;
  const grossMarginUsd = Number((platformUsdBilled - liumUsdBilled).toFixed(4));

  const run = await databases.createDocument(
    databaseId,
    collections.reconciliationRuns,
    ID.unique(),
    {
      window_start: windowStart,
      window_end: windowEnd,
      master_balance_usd: master.balanceUsd,
      lium_usd_billed: liumUsdBilled,
      platform_usd_billed: platformUsdBilled,
      gross_margin_usd: grossMarginUsd,
      fault_closes_count: faultClosesCount,
      details_json: JSON.stringify(rentals.rows).slice(0, 16000),
    }
  );

  const threshold = alertSettings?.master_balance_alert_threshold_usd ?? 100;
  if (master.balanceUsd < threshold) {
    await sendOperatorAlert({
      severity: "critical",
      title: "Master Lium Balance Low",
      message: `Your wholesale Lium balance ($${master.balanceUsd.toFixed(2)}) dropped below the alert threshold ($${threshold.toFixed(2)}). Top up immediately to avoid interrupting customer pods.`,
      fields: {
        "Master Balance": `$${master.balanceUsd.toFixed(2)}`,
        Threshold: `$${threshold.toFixed(2)}`,
      },
    });
  }

  if (faultClosesCount > 0) {
    await sendOperatorAlert({
      severity: "warning",
      title: "Provider Fault Closes Detected Today",
      message: `${faultClosesCount} rental(s) closed due to provider/platform faults today (${today}).`,
      fields: {
        "Lium Wholesale Billed": `$${liumUsdBilled.toFixed(2)}`,
        "Platform Retail Billed": `$${platformUsdBilled.toFixed(2)}`,
      },
    });
  }

  // Bill and settle persistent volume costs over a rolling 4-day window (D-4..D-1)
  // to capture Lium's ~2-day AWS egress settlement adjustments.
  let volumesBilledCount = 0;
  let volumeAdjustmentsCount = 0;
  let liumVolumeUsdBilled = 0;
  let platformVolumeUsdBilled = 0;
  let volumesAutoDeletedCount = 0;
  let allVolumes: VolumeDoc[] = [];

  try {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const lookbackStart = new Date(
      Date.now() - VOLUME_SETTLEMENT_LOOKBACK_DAYS * 86_400_000
    )
      .toISOString()
      .slice(0, 10);

    const [volCosts, rules, loadedVolumes] = await Promise.all([
      getLiumVolumeCosts({ startDate: lookbackStart, endDate: yesterday }),
      getActivePricingRules(),
      listAllVolumes(databases),
    ]);

    allVolumes = loadedVolumes;
    const storageMarkup = getStorageMarkupPercent(rules);
    const volByLiumId = new Map(allVolumes.map((v) => [v.lium_volume_id, v]));

    for (const row of volCosts) {
      const wholesaleUsd = Number(row.chargeable_cost ?? 0);
      if (!Number.isFinite(wholesaleUsd) || wholesaleUsd < 0) continue;

      const vol = volByLiumId.get(row.volume_id);
      if (!vol) continue;

      const day = (row.date || yesterday).slice(0, 10);
      const targetRetailMicro = usdToMicroUsd(
        wholesaleUsd * (1 + storageMarkup / 100)
      );

      // Sum all prior ledger entries for this volume & day (initial + any prior adjustments)
      const dayRefPrefix = `vol_${vol.$id}_${day}`;
      const existingLedgerRes = await databases.listDocuments(
        databaseId,
        collections.creditLedger,
        [
          Query.equal("user_id", vol.user_id),
          Query.startsWith("reference_id", dayRefPrefix),
          Query.limit(50),
        ]
      );

      const existingEntries =
        existingLedgerRes.documents as unknown as CreditLedgerDoc[];
      // Positive micro-USD representing net amount billed to user so far for (vol, day)
      const alreadyBilledMicro = existingEntries.reduce(
        (sum, entry) => sum - Number(entry.amount_micro_usd || 0),
        0
      );

      const deltaMicro = targetRetailMicro - alreadyBilledMicro;
      if (Math.abs(deltaMicro) < VOLUME_DELTA_EPSILON_MICRO_USD) {
        continue;
      }

      const isInitial = existingEntries.length === 0;
      if (isInitial && deltaMicro <= 0) continue;

      const referenceId = isInitial
        ? dayRefPrefix
        : `${dayRefPrefix}_adj_${targetRetailMicro}`;

      const tx = await applyLedgerTransaction({
        userId: vol.user_id,
        type: deltaMicro > 0 ? "pod_usage" : "refund",
        amountMicroUsd: -deltaMicro,
        referenceId,
        note: isInitial
          ? `Persistent volume "${vol.name}" storage & egress (${day})`
          : deltaMicro > 0
            ? `Persistent volume "${vol.name}" AWS settlement adjustment (${day})`
            : `Persistent volume "${vol.name}" AWS settlement refund (${day})`,
      });

      if (!tx.duplicate) {
        if (isInitial) {
          volumesBilledCount++;
        } else {
          volumeAdjustmentsCount++;
        }
        liumVolumeUsdBilled += wholesaleUsd;
        platformVolumeUsdBilled += deltaMicro / 1_000_000;

        const nextTotalBilled = Math.max(
          0,
          Number(vol.total_billed_micro_usd || 0) + deltaMicro
        );
        const nextLastBilledDate =
          !vol.last_billed_date || day > vol.last_billed_date
            ? day
            : vol.last_billed_date;

        await databases.updateDocument(databaseId, collections.volumes, vol.$id, {
          last_billed_date: nextLastBilledDate,
          total_billed_micro_usd: nextTotalBilled,
        });
        vol.last_billed_date = nextLastBilledDate;
        vol.total_billed_micro_usd = nextTotalBilled;
      }
    }
  } catch (volErr) {
    console.warn("[reconcile:volumes] skipped volume billing:", volErr);
  }

  // Enforce negative-balance volume policy (mirrors Lium: warn < $0, auto-delete after 48h at <= -$5.00)
  try {
    const activeByUser = new Map<string, VolumeDoc[]>();
    for (const v of allVolumes) {
      if (v.status !== "active") continue;
      const list = activeByUser.get(v.user_id) || [];
      list.push(v);
      activeByUser.set(v.user_id, list);
    }

    const nowMs = Date.now();
    for (const [userId, userVolumes] of activeByUser.entries()) {
      const profileRes = await databases.listDocuments(
        databaseId,
        collections.userProfiles,
        [Query.equal("user_id", userId), Query.limit(1)]
      );
      const profile = profileRes.documents[0] as unknown as
        | UserProfileDoc
        | undefined;
      if (!profile || profile.balance_micro_usd >= 0) continue;

      const balanceUsd = profile.balance_micro_usd / 1_000_000;
      const volumeNames = userVolumes.map((v) => v.name);

      if (profile.balance_micro_usd <= VOLUME_DELETION_BALANCE_MICRO_USD) {
        const breachStartMs = await findContinuousBreachStartMs(
          databases,
          userId,
          VOLUME_DELETION_BALANCE_MICRO_USD
        );
        const elapsedMs = breachStartMs ? nowMs - breachStartMs : 0;

        if (breachStartMs && elapsedMs >= VOLUME_DELETION_GRACE_MS) {
          for (const vol of userVolumes) {
            try {
              await deleteLiumVolume(vol.lium_volume_id);
            } catch (delErr) {
              if (!(delErr instanceof LiumApiError && delErr.status === 404)) {
                console.error(
                  `[reconcile:volumes] failed deleting delinquent volume ${vol.$id}:`,
                  delErr
                );
                continue;
              }
            }
            await databases.updateDocument(
              databaseId,
              collections.volumes,
              vol.$id,
              { status: "deleted" }
            );
            volumesAutoDeletedCount++;
          }

          if (profile.email) {
            await sendNegativeBalanceVolumeEmail({
              to: profile.email,
              name: profile.name || undefined,
              balanceUsd,
              volumeNames,
              deleted: true,
            });
          }

          await sendOperatorAlert({
            severity: "warning",
            title: "Delinquent Persistent Volumes Auto-Deleted",
            message: `Deleted ${userVolumes.length} persistent volume(s) for user ${profile.email || userId} after balance stayed at or below -$5.00 for 48+ hours.`,
            fields: {
              User: profile.email || userId,
              Balance: formatMicroUsd(profile.balance_micro_usd, 2),
              Volumes: volumeNames.join(", "),
            },
          });
          continue;
        }

        // Still within 48h grace window — warn at most once per 24h
        const lastWarnMs = profile.volume_negative_warned_at
          ? Date.parse(profile.volume_negative_warned_at)
          : 0;
        if (!lastWarnMs || nowMs - lastWarnMs >= VOLUME_WARN_COOLDOWN_MS) {
          const hoursRemaining = Math.max(
            1,
            (VOLUME_DELETION_GRACE_MS - elapsedMs) / 3_600_000
          );
          if (profile.email) {
            await sendNegativeBalanceVolumeEmail({
              to: profile.email,
              name: profile.name || undefined,
              balanceUsd,
              volumeNames,
              deleted: false,
              hoursUntilDeletion: hoursRemaining,
            });
          }
          await databases
            .updateDocument(databaseId, collections.userProfiles, profile.$id, {
              volume_negative_warned_at: new Date(nowMs).toISOString(),
            })
            .catch(() => {
              // Ignore if volume_negative_warned_at attribute hasn't been provisioned yet
            });
        }
      } else {
        // Negative balance between -$5.00 and $0 — warn at most once per 24h
        const lastWarnMs = profile.volume_negative_warned_at
          ? Date.parse(profile.volume_negative_warned_at)
          : 0;
        if (!lastWarnMs || nowMs - lastWarnMs >= VOLUME_WARN_COOLDOWN_MS) {
          if (profile.email) {
            await sendNegativeBalanceVolumeEmail({
              to: profile.email,
              name: profile.name || undefined,
              balanceUsd,
              volumeNames,
              deleted: false,
            });
          }
          await databases
            .updateDocument(databaseId, collections.userProfiles, profile.$id, {
              volume_negative_warned_at: new Date(nowMs).toISOString(),
            })
            .catch(() => {
              // Ignore if volume_negative_warned_at attribute hasn't been provisioned yet
            });
        }
      }
    }
  } catch (negErr) {
    console.warn("[reconcile:volumes] skipped negative-balance check:", negErr);
  }

  // Reconcile cached user balances against authoritative credit_ledger sums
  let balanceDriftsCorrected = 0;
  try {
    const balanceRecon = await reconcileUserBalances();
    balanceDriftsCorrected = balanceRecon.drifts.length;
    if (balanceRecon.drifts.length > 0) {
      const sample = balanceRecon.drifts
        .slice(0, 5)
        .map(
          (d) =>
            `${d.email || d.userId}: ${formatMicroUsd(d.previousBalanceMicroUsd, 4)} -> ${formatMicroUsd(d.ledgerSumMicroUsd, 4)}`
        )
        .join("; ");
      await sendOperatorAlert({
        severity: "warning",
        title: "Wallet Balance Drift Reconciled",
        message: `Corrected ${balanceRecon.drifts.length} user wallet balance(s) out of ${balanceRecon.checkedUsers} checked to match credit_ledger totals.`,
        fields: {
          "Users Checked": String(balanceRecon.checkedUsers),
          "Drifts Fixed": String(balanceRecon.drifts.length),
          Sample: sample,
        },
      });
    }
  } catch (balErr) {
    console.warn("[reconcile:balances] skipped balance reconciliation:", balErr);
  }

  return {
    runId: run.$id,
    masterBalanceUsd: master.balanceUsd,
    liumUsdBilled,
    platformUsdBilled,
    grossMarginUsd,
    faultClosesCount,
    volumesBilledCount,
    volumeAdjustmentsCount,
    volumesAutoDeletedCount,
    liumVolumeUsdBilled: Number(liumVolumeUsdBilled.toFixed(4)),
    platformVolumeUsdBilled: Number(platformVolumeUsdBilled.toFixed(4)),
    balanceDriftsCorrected,
  };
}
