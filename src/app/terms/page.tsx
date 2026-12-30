import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { buildPageMetadata } from "@/lib/seo";
import { getActivePaymentProviderInfo } from "@/lib/payment-provider";
import { LegalShell } from "@/components/legal-shell";

export const metadata: Metadata = buildPageMetadata({
  title: `Terms of Service — ${BRAND.name}`,
  description: `Read the ${BRAND.name} Terms of Service covering dedicated GPU compute containers, per-second prepaid billing, storage, and compliance.`,
  path: "/terms",
});

export default function TermsPage() {
  const mor = getActivePaymentProviderInfo();
  return (
    <LegalShell title="Terms of Service">
      <p>
        Welcome to {BRAND.name}. By creating an account, purchasing prepaid GPU
        compute credits, or deploying GPU containers through our platform, you
        agree to these Terms of Service, our{" "}
        <Link href="/privacy" className="text-emerald-400 hover:underline">
          Privacy Policy
        </Link>
        , our{" "}
        <Link href="/refunds" className="text-emerald-400 hover:underline">
          Refund Policy
        </Link>
        , and our{" "}
        <Link href="/aup" className="text-emerald-400 hover:underline">
          Acceptable Use &amp; Export Control Policy
        </Link>
        .
      </p>

      <h2>1. Service Description</h2>
      <p>
        {BRAND.name} provides on-demand, dedicated Secure-tier NVIDIA GPU
        compute containers, persistent network storage volumes, and optional
        S3-backed pod backups, metered per second on a strict prepaid credit
        basis. Underlying GPU compute capacity is provisioned via API on
        datacenter infrastructure sourced from an upstream cloud compute
        provider.
      </p>

      <h2>2. Prepaid Credits, Merchant of Record &amp; Billing</h2>
      <ul>
        <li>
          All orders, payments, global tax calculation/remittance (VAT, GST, and
          sales tax), and tax-compliant invoices are processed by our Merchant
          of Record, <strong>{mor.name}</strong> (<code>{mor.domain}</code>),
          which acts as the legal reseller of prepaid credit packs and may
          appear on your payment statement.
        </li>
        <li>
          Listed credit pack prices ($10, $25, $50, $100 USD) are tax-exclusive;
          applicable local taxes are calculated and displayed by {mor.name}{" "}
          prior to payment confirmation.
        </li>
        <li>
          Accounts start at $0.00 balance with no recurring subscriptions.
          Prepaid credits do not expire for accounts in good standing. Launching
          a pod requires a minimum credit buffer equal to 30 minutes of retail
          runtime.
        </li>
        <li>
          Running pods are metered continuously per second. When your credit
          balance reaches $0.00, active pods are automatically terminated and
          ephemeral local disk data is deleted.
        </li>
        <li>
          Persistent Volumes and S3 Backups incur ongoing storage charges until
          you delete them from the Console.
        </li>
        <li>
          All completed prepaid credit top-ups are final and non-refundable,
          with the sole exception of verified accidental duplicate charges from
          the same card as detailed in our{" "}
          <Link href="/refunds" className="text-emerald-400 hover:underline">
            Refund Policy
          </Link>
          . Initiating a payment dispute or chargeback results in immediate
          reversal of disputed credits and termination of active pods.
        </li>
      </ul>

      <h2>3. Acceptable Use &amp; Sanctions Compliance</h2>
      <p>
        You must comply with our{" "}
        <Link href="/aup" className="text-emerald-400 hover:underline">
          Acceptable Use &amp; Export Control Policy
        </Link>{" "}
        and all applicable export control and sanctions laws. Cryptocurrency
        mining, adult or explicit/NSFW content, non-consensual synthetic media /
        deepfakes, malware/DDoS, any illegal workloads—including when run
        through pre-built or user-deployed templates such as ComfyUI or custom
        Docker images—and access from embargoed jurisdictions are strictly
        prohibited and result in immediate account termination without refund.
      </p>

      <h2>4. Data &amp; Security Responsibility</h2>
      <p>
        You are solely responsible for securing your SSH keys, backing up
        critical data, and avoiding storage of sensitive unencrypted secrets on
        non-CVM compute nodes.
      </p>

      <h2>5. Limitation of Liability</h2>
      <p>
        Compute infrastructure is provided on an &quot;as-is&quot; and
        &quot;as-available&quot; basis. To the maximum extent permitted by law,{" "}
        {BRAND.name}&apos;s aggregate liability is limited to the prepaid credit
        amount you paid in the 30 days preceding any claim.
      </p>

      <h2>6. Contact &amp; Customer Support</h2>
      <p>
        For billing, account, or legal inquiries, contact our support team at{" "}
        <a
          href={`mailto:${BRAND.supportEmail}`}
          className="text-emerald-400 hover:underline"
        >
          {BRAND.supportEmail}
        </a>{" "}
        or open a ticket via the{" "}
        <Link href="/tickets" className="text-emerald-400 hover:underline">
          Support Portal
        </Link>
        .
      </p>
    </LegalShell>
  );
}
