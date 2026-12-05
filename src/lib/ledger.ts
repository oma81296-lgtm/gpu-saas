import { ID, Query } from "node-appwrite";
import { APPWRITE_CONFIG, CreditLedgerDoc, UserProfileDoc } from "./appwrite/config";
import { createAdminAppwrite } from "./appwrite/server";

export interface LedgerEntryInput {
  userId: string;
  type: CreditLedgerDoc["type"];
  amountMicroUsd: number; // positive for credit, negative for debit
  referenceId?: string;
  podId?: string;
  note?: string;
}

function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: number; type?: string; message?: string };
  return (
    e.code === 409 ||
    e.type === "document_already_exists" ||
    (typeof e.message === "string" &&
      e.message.toLowerCase().includes("already exists"))
  );
}

function isAtomicEndpointUnsupported(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: number; type?: string };
  return e.code === 404 || e.code === 405 || e.code === 501;
}

/**
 * Records an immutable ledger entry and atomically updates the user's cached balance.
 * Enforces idempotency both via pre-check and Appwrite's unique index on
 * `reference_id` (catching 409 BEFORE modifying `user_profiles`), preventing
 * double-credit races between concurrent webhooks and client verification calls.
 * Uses Appwrite atomic increment/decrement to avoid lost-update races when
 * concurrent top-ups and metering debits touch the same user profile.
 */
export async function applyLedgerTransaction(input: LedgerEntryInput): Promise<{
  duplicate: boolean;
  balanceMicroUsd: number;
  entry?: CreditLedgerDoc;
}> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  if (input.referenceId) {
    const existing = await databases.listDocuments(
      databaseId,
      collections.creditLedger,
      [Query.equal("reference_id", input.referenceId), Query.limit(1)]
    );
    if (existing.documents.length > 0) {
      const doc = existing.documents[0] as unknown as CreditLedgerDoc;
      return {
        duplicate: true,
        balanceMicroUsd: doc.balance_after_micro_usd,
        entry: doc,
      };
    }
  }

  const profileRes = await databases.listDocuments(
    databaseId,
    collections.userProfiles,
    [Query.equal("user_id", input.userId), Query.limit(1)]
  );

  if (profileRes.documents.length === 0) {
    throw new Error(`User profile not found for user_id=${input.userId}`);
  }

  const profile = profileRes.documents[0] as unknown as UserProfileDoc;
  const delta = Math.trunc(input.amountMicroUsd);
  const estimatedBalance = profile.balance_micro_usd + delta;

  let entry: CreditLedgerDoc;
  try {
    entry = (await databases.createDocument(
      databaseId,
      collections.creditLedger,
      ID.unique(),
      {
        user_id: input.userId,
        type: input.type,
        amount_micro_usd: delta,
        balance_after_micro_usd: estimatedBalance,
        reference_id: input.referenceId || null,
        pod_id: input.podId || null,
        note: input.note || null,
      }
    )) as unknown as CreditLedgerDoc;
  } catch (err) {
    if (input.referenceId && isDuplicateKeyError(err)) {
      const existing = await databases.listDocuments(
        databaseId,
        collections.creditLedger,
        [Query.equal("reference_id", input.referenceId), Query.limit(1)]
      );
      const doc = existing.documents[0] as unknown as CreditLedgerDoc | undefined;
      return {
        duplicate: true,
        balanceMicroUsd: doc?.balance_after_micro_usd ?? profile.balance_micro_usd,
        entry: doc,
      };
    }
    throw err;
  }

  let actualBalance = estimatedBalance;

  if (delta !== 0) {
    try {
      const updatedProfile = (
        delta > 0
          ? await databases.incrementDocumentAttribute(
              databaseId,
              collections.userProfiles,
              profile.$id,
              "balance_micro_usd",
              delta
            )
          : await databases.decrementDocumentAttribute(
              databaseId,
              collections.userProfiles,
              profile.$id,
              "balance_micro_usd",
              Math.abs(delta)
            )
      ) as unknown as UserProfileDoc;

      if (typeof updatedProfile?.balance_micro_usd === "number") {
        actualBalance = updatedProfile.balance_micro_usd;
      }

      // Reset low-balance warning flag separately so we never overwrite balance_micro_usd
      if (delta > 0 && profile.low_balance_warned_at) {
        await databases
          .updateDocument(databaseId, collections.userProfiles, profile.$id, {
            low_balance_warned_at: null,
          })
          .catch(() => {});
      }
    } catch (err) {
      if (!isAtomicEndpointUnsupported(err)) {
        throw err;
      }
      // Fallback for older self-hosted Appwrite instances without atomic increment/decrement
      await databases.updateDocument(
        databaseId,
        collections.userProfiles,
        profile.$id,
        {
          balance_micro_usd: estimatedBalance,
          ...(delta > 0 ? { low_balance_warned_at: null } : {}),
        }
      );
    }
  }

  // If a concurrent transaction shifted the balance between read and atomic update,
  // best-effort align the ledger entry's snapshot to the true post-update balance.
  if (actualBalance !== estimatedBalance) {
    entry = { ...entry, balance_after_micro_usd: actualBalance };
    await databases
      .updateDocument(databaseId, collections.creditLedger, entry.$id, {
        balance_after_micro_usd: actualBalance,
      })
      .catch(() => {});
  }

  return { duplicate: false, balanceMicroUsd: actualBalance, entry };
}

export interface BalanceDriftRecord {
  userId: string;
  email: string | null;
  previousBalanceMicroUsd: number;
  ledgerSumMicroUsd: number;
  driftMicroUsd: number;
}

/**
 * Reconciles every user's cached `user_profiles.balance_micro_usd` against
 * the authoritative sum of their `credit_ledger` entries and corrects any drift.
 */
export async function reconcileUserBalances(): Promise<{
  checkedUsers: number;
  drifts: BalanceDriftRecord[];
}> {
  const { databases } = createAdminAppwrite();
  const { databaseId, collections } = APPWRITE_CONFIG;

  const drifts: BalanceDriftRecord[] = [];
  let checkedUsers = 0;
  let userCursor: string | null = null;

  while (true) {
    const userQueries = [Query.limit(100)];
    if (userCursor) userQueries.push(Query.cursorAfter(userCursor));

    const profilesRes = await databases.listDocuments(
      databaseId,
      collections.userProfiles,
      userQueries
    );
    const profiles = profilesRes.documents as unknown as UserProfileDoc[];
    if (profiles.length === 0) break;

    for (const profile of profiles) {
      checkedUsers++;
      let ledgerSum = 0;
      let ledgerCursor: string | null = null;

      while (true) {
        const ledgerQueries = [
          Query.equal("user_id", profile.user_id),
          Query.limit(100),
        ];
        if (ledgerCursor) ledgerQueries.push(Query.cursorAfter(ledgerCursor));

        const ledgerRes = await databases.listDocuments(
          databaseId,
          collections.creditLedger,
          ledgerQueries
        );
        const docs = ledgerRes.documents as unknown as CreditLedgerDoc[];
        if (docs.length === 0) break;

        for (const doc of docs) {
          ledgerSum += Math.trunc(Number(doc.amount_micro_usd || 0));
        }

        if (docs.length < 100) break;
        ledgerCursor = docs[docs.length - 1].$id;
      }

      const cachedBalance = Math.trunc(Number(profile.balance_micro_usd || 0));
      if (ledgerSum !== cachedBalance) {
        await databases.updateDocument(
          databaseId,
          collections.userProfiles,
          profile.$id,
          { balance_micro_usd: ledgerSum }
        );
        drifts.push({
          userId: profile.user_id,
          email: profile.email || null,
          previousBalanceMicroUsd: cachedBalance,
          ledgerSumMicroUsd: ledgerSum,
          driftMicroUsd: ledgerSum - cachedBalance,
        });
      }
    }

    if (profiles.length < 100) break;
    userCursor = profiles[profiles.length - 1].$id;
  }

  return { checkedUsers, drifts };
}
