import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import { buildPageMetadata } from "@/lib/seo";
import { LegalShell } from "@/components/legal-shell";

export const metadata: Metadata = buildPageMetadata({
  title: `Acceptable Use & Export Control Policy — ${BRAND.name}`,
  description: `Review prohibited workloads, export control, and sanctions compliance requirements for running GPU pods on ${BRAND.name}.`,
  path: "/aup",
});

export default function AupPage() {
  return (
    <LegalShell title="Acceptable Use & Export Control Policy">
      <p>
        To keep {BRAND.name} reliable, lawful, and compliant with our upstream
        compute network and payment partners, all users must strictly adhere to
        this policy.
      </p>

      <h2>1. Prohibited Workloads</h2>
      <ul>
        <li>
          <strong>Cryptocurrency Mining:</strong> Proof-of-Work mining, mining
          pools (e.g., <code>stratum+tcp</code>), or crypto-jacking workloads
          are strictly prohibited on all pods.
        </li>
        <li>
          <strong>Abusive or Malicious Activity:</strong> Malware distribution,
          ransomware, botnets, DDoS attacks, port scanning, credential stuffing,
          phishing, or spam.
        </li>
        <li>
          <strong>Prohibited Synthetic Media &amp; Adult/Explicit Content:</strong>{" "}
          Adult, sexually explicit, or NSFW content generation or hosting,
          non-consensual deepfakes, face-swap tools, CSAM, or any unlawful
          content. These prohibitions apply across all workloads, including
          pre-built or user-deployed templates such as <strong>ComfyUI</strong>,
          Stable Diffusion, or custom Docker images.
        </li>
        <li>
          <strong>Host Interference:</strong> Attempting to escape containers,
          probe host networks, or disrupt other tenants.
        </li>
      </ul>

      <h2>2. Export Control &amp; Sanctions Compliance</h2>
      <p>
        You may not register, purchase credits, deploy pods, or resell{" "}
        {BRAND.name} compute if you are located in, resident in, or acting on
        behalf of:
      </p>
      <ul>
        <li>
          Cuba, Iran, North Korea, Syria, Russia, Belarus, or the Crimea,
          Donetsk (DNR), or Luhansk (LNR) regions of Ukraine, or any other
          comprehensively embargoed jurisdiction.
        </li>
        <li>
          Any individual or entity listed on US (OFAC SDN, Entity List, Denied
          Persons), UK, or EU restricted party lists.
        </li>
      </ul>

      <h2>3. Enforcement &amp; Abuse Reporting</h2>
      <p>
        {BRAND.name} applies automated pre-launch workload screening and
        jurisdiction checks. Violations result in immediate termination of
        running pods and permanent account suspension. To report abuse or
        compliance concerns, contact{" "}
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
