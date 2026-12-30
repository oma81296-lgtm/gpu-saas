import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { buildPageMetadata } from "@/lib/seo";
import { getActivePaymentProviderInfo } from "@/lib/payment-provider";
import { LegalShell } from "@/components/legal-shell";

export const metadata: Metadata = buildPageMetadata({
  title: `Privacy Policy — ${BRAND.name}`,
  description: `Learn how ${BRAND.name} collects, uses, and protects account, operational, and compliance data across our GPU cloud platform.`,
  path: "/privacy",
});

export default function PrivacyPage() {
  const mor = getActivePaymentProviderInfo();
  return (
    <LegalShell title="Privacy Policy">
      <p>
        This Privacy Policy explains how {BRAND.name} collects, uses, and
        protects your information when you use our GPU cloud platform.
      </p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li>
          <strong>Account Data:</strong> Name, email address, and authentication
          identifiers (via Appwrite Auth and optional GitHub/Google OAuth).
        </li>
        <li>
          <strong>Operational Data:</strong> Public SSH keys you upload, pod
          launch metadata, usage telemetry, volume/backup records, and credit
          ledger entries.
        </li>
        <li>
          <strong>Compliance &amp; Security Data:</strong> Request IP country
          headers used solely to enforce export control, sanctions, and fraud
          prevention.
        </li>
      </ul>

      <h2>2. Payment Information</h2>
      <p>
        All card and payment details are processed directly by our Merchant of
        Record, <strong>{mor.name}</strong>. {BRAND.name} never collects,
        touches, or stores raw credit card numbers or CVVs on our servers.
      </p>

      <h2>3. Infrastructure Sub-Processors</h2>
      <p>
        When you deploy a GPU pod, {BRAND.name} provisions compute on upstream
        GPU infrastructure using an <strong>opaque customer reference ID</strong>{" "}
        (never your email address or personal name).
      </p>

      <h2>4. Data Retention &amp; Deletion</h2>
      <p>
        You may delete SSH keys, volumes, and backups at any time from the
        Console. Financial ledger records and tax invoices issued through our
        Merchant of Record ({mor.name}) are retained as required for tax and
        accounting compliance.
      </p>

      <h2>5. Privacy Inquiries &amp; Contact</h2>
      <p>
        To request account deletion, data export, or ask questions about this
        Privacy Policy, email{" "}
        <a
          href={`mailto:${BRAND.supportEmail}`}
          className="text-emerald-400 hover:underline"
        >
          {BRAND.supportEmail}
        </a>
        .
      </p>
    </LegalShell>
  );
}
