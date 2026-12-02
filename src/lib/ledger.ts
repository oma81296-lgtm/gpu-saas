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

/**
 * Records an immutable ledger entry and updates the user's cached balance.
 * Enforces idempotency both via pre-check and Appwrite's unique index on
 * `reference_id` (catching 409 BEFORE modifying `user_profiles`), preventing
 * double-credit races between concurrent webhooks and client verification calls.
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
  const newBalance = profile.balance_micro_usd + delta;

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
        balance_after_micro_usd: newBalance,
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

  await databases.updateDocument(
    databaseId,
    collections.userProfiles,
    profile.$id,
    {
      balance_micro_usd: newBalance,
      ...(delta > 0 ? { low_balance_warned_at: null } : {}),
    }
  );

  return { duplicate: false, balanceMicroUsd: newBalance, entry };
}
