import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { buildPageMetadata } from "@/lib/seo";
import { getActivePaymentProviderInfo } from "@/lib/payment-provider";
import { LegalShell } from "@/components/legal-shell";

export const metadata: Metadata = buildPageMetadata({
  title: `Refund Policy — ${BRAND.name}`,
  description: `${BRAND.name} prepaid GPU credit refund policy, duplicate charge exceptions, and hardware fault credit adjustments.`,
  path: "/refunds",
});

export default function RefundsPage() {
  const mor = getActivePaymentProviderInfo();
  return (
    <LegalShell title="Refund Policy">
      <p>
        {BRAND.name} operates on a transparent, prepaid per-second billing model
        with no recurring subscriptions or hidden commitments. Prepaid credits
        do not expire for accounts in good standing.
      </p>

      <h2>1. Strict No-Refund Policy</h2>
      <p>
        All completed prepaid credit top-ups are <strong>final and non-refundable</strong>{" "}
        once credited to your {BRAND.name} wallet. We do not issue cash or card
        refunds for unused, partially used, or consumed credits, compute
        seconds, persistent volume storage, or backup storage. Please verify
        your top-up amount carefully before completing checkout.
      </p>

      <h2>2. Sole Exception: Accidental Duplicate Charges</h2>
      <p>
        The <strong>only</strong> case eligible for a refund is a verified
        accidental duplicate (double) charge where the exact same card or
        payment method was charged twice for the same top-up in error. To
        qualify, you must report the duplicate charge within{" "}
        <strong>7 days</strong> of the transaction with both {mor.name} order
        receipt IDs, and the duplicate credits must remain unused in your
        wallet.
      </p>

      <h2>3. Provider or Hardware Faults</h2>
      <p>
        If a running Secure-tier pod terminates unexpectedly due to a verified
        upstream provider or hardware fault (<code>fault_closed</code>), billing
        stops immediately at the time of interruption and you may request a
        goodwill <strong>wallet credit adjustment</strong> (applied to your{" "}
        {BRAND.name} credit balance, not a card refund) for affected runtime.
      </p>

      <h2>4. Policy Violations &amp; Chargebacks</h2>
      <p>
        Accounts terminated for violating our{" "}
        <Link href="/aup" className="text-emerald-400 hover:underline">
          Acceptable Use &amp; Export Control Policy
        </Link>{" "}
        (including cryptocurrency mining, adult/explicit content, deepfakes,
        fraud, or sanctions circumvention) are permanently suspended and forfeit
        any remaining credit balance without refund. Initiating an unauthorized
        payment dispute or chargeback results in immediate credit reversal and
        termination of active pods.
      </p>

      <h2>5. Reporting an Accidental Duplicate Charge</h2>
      <p>
        To report an accidental duplicate charge from the same card, email us at{" "}
        <a
          href={`mailto:${BRAND.supportEmail}`}
          className="text-emerald-400 hover:underline"
        >
          {BRAND.supportEmail}
        </a>{" "}
        or submit a ticket via our{" "}
        <Link href="/tickets" className="text-emerald-400 hover:underline">
          Support Portal
        </Link>{" "}
        with your Account ID (available in the header profile menu) and both{" "}
        {mor.name} order receipt IDs. Approved duplicate-charge refunds are
        processed back to your original payment method via our Merchant of
        Record, <strong>{mor.name}</strong>.
      </p>
    </LegalShell>
  );
}
