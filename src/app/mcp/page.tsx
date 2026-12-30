import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Cpu,
  HardDrive,
  KeyRound,
  Lock,
  MessageSquare,
  Play,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { BRAND } from "@/lib/brand";
import { getDocsHref } from "@/lib/domains";
import { LandingHeader } from "@/components/landing-header";
import { LandingAccountCta } from "@/components/landing-interactive";
import {
  McpEndpointCopyBar,
  McpSetupTabs,
} from "@/components/mcp-setup-tabs";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/json-ld";
import { buildAbsoluteUrl, buildPageMetadata } from "@/lib/seo";
import { buttonVariants } from "@/components/ui/button-variants";
import { Badge, Card } from "@/components/ui/primitives";

export const metadata: Metadata = buildPageMetadata({
  title: `Remote GPU MCP Server for Claude & Cursor — ${BRAND.name}`,
  description: `Connect Claude, Cursor, Claude Code, or any MCP-compatible AI agent to ${BRAND.name}'s Remote MCP server to quote GPUs, deploy Secure-tier pods, run commands, and manage storage within your prepaid budget.`,
  path: "/mcp",
});

const TOOL_GROUPS = [
  {
    title: "Discovery & Quoting",
    icon: Cpu,
    accent: "bg-emerald-500/15 text-emerald-400",
    tools: [
      {
        name: "list_gpus",
        desc: "Browse available Secure-tier NVIDIA nodes with VRAM, specs, and retail rates.",
      },
      {
        name: "get_gpu_prices",
        desc: "Compare minimum and maximum hourly rates grouped by GPU model.",
      },
      {
        name: "quote_rent",
        desc: "Estimate exact compute cost for a node and duration before launching.",
      },
      {
        name: "list_templates",
        desc: "List curated one-click AI templates (PyTorch, JupyterLab, vLLM, CUDA, Ollama).",
      },
      {
        name: "get_balance",
        desc: "Check your current prepaid wallet balance and remaining runway.",
      },
    ],
  },
  {
    title: "Pod Lifecycle & Billing",
    icon: Play,
    accent: "bg-cyan-500/15 text-cyan-400",
    tools: [
      {
        name: "deploy_pod",
        desc: "Launch a dedicated GPU pod with a template, optional volume, or backup restore.",
      },
      {
        name: "list_pods",
        desc: "List all active and recent GPU pods with status and hourly rates.",
      },
      {
        name: "get_pod",
        desc: "Inspect SSH connection details, exposed HTTP ports, and container state.",
      },
      {
        name: "prepare_stop",
        desc: "Preview final cost and generate a confirmation token before stopping a pod.",
      },
      {
        name: "stop_pod",
        desc: "Terminate a running pod cleanly using its confirmation token.",
      },
      {
        name: "create_topup_link",
        desc: "Generate a hosted checkout link when your wallet needs additional credits.",
      },
    ],
  },
  {
    title: "Execution & Telemetry",
    icon: Terminal,
    accent: "bg-violet-500/15 text-violet-400",
    tools: [
      {
        name: "exec_in_pod",
        desc: "Run shell commands directly inside a running pod and capture stdout/stderr.",
      },
      {
        name: "get_pod_utilization",
        desc: "Inspect real-time GPU compute, VRAM usage, temperature, and power draw.",
      },
      {
        name: "reboot_pod",
        desc: "Restart a pod container cleanly without losing attached volume data.",
      },
      {
        name: "reset_pod_gpu",
        desc: "Trigger a GPU reset when recovering from CUDA OOM or wedged processes.",
      },
    ],
  },
  {
    title: "Persistent Storage & Backups",
    icon: HardDrive,
    accent: "bg-amber-500/15 text-amber-300",
    tools: [
      {
        name: "list_volumes",
        desc: "List attachable persistent volumes for model weights and datasets.",
      },
      {
        name: "create_volume",
        desc: "Provision a new persistent volume that survives across pod sessions.",
      },
      {
        name: "list_backups",
        desc: "View saved pod backup snapshots available for restore.",
      },
      {
        name: "create_backup",
        desc: "Snapshot a running pod's directory on demand for safe checkpointing.",
      },
    ],
  },
] as const;

const EXAMPLE_PROMPTS = [
  "Compare available H100 and RTX 4090 hourly rates, then quote 3 hours on the lowest-cost 80 GB option.",
  "Deploy a PyTorch pod on an available RTX 4090 with my persistent volume attached, and share the SSH command.",
  "Check GPU utilization on my active pod — if it has been idle, prepare and stop it so I stop paying.",
] as const;

export default function McpPage() {
  const docsLink = getDocsHref("/");
  const mcpDocsLink = getDocsHref("/mcp/setup");
  const baseUrl = BRAND.appUrl.replace(/\/$/, "");
  const mcpEndpoint = `${baseUrl}/api/mcp`;

  const mcpJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: buildAbsoluteUrl("/"),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Remote MCP Server",
            item: buildAbsoluteUrl("/mcp"),
          },
        ],
      },
      {
        "@type": "SoftwareApplication",
        name: `${BRAND.name} Remote MCP Server`,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Any",
        url: buildAbsoluteUrl("/mcp"),
        description: `Standards-compliant Remote MCP server at ${mcpEndpoint} enabling Claude, Cursor, and Claude Code to quote GPUs, deploy pods, run commands, and manage persistent storage.`,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
      },
    ],
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <JsonLd data={mcpJsonLd} />
      <LandingHeader docsHref={docsLink.href} docsExternal={docsLink.external} />

      <main className="mx-auto max-w-7xl px-4 pt-12 pb-20 sm:px-6 lg:px-8 lg:pt-16 lg:pb-24">
        {/* Hero */}
        <section
          aria-labelledby="mcp-page-heading"
          className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 px-6 py-12 sm:px-10 sm:py-14 lg:px-14"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl"
          />

          <div className="relative max-w-3xl space-y-6">
            <Badge variant="cyan" className="text-xs">
              <Bot className="h-3.5 w-3.5" />
              Streamable HTTP · OAuth 2.1 &amp; Personal Keys
            </Badge>

            <h1
              id="mcp-page-heading"
              className="text-3xl font-bold tracking-tight text-white sm:text-5xl lg:leading-[1.1]"
            >
              {BRAND.name} Remote MCP Server
            </h1>

            <p className="max-w-2xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              Connect Claude, Cursor, Claude Code, or any MCP-compatible AI
              agent directly to your GPU fleet. Quote available NVIDIA nodes,
              deploy pods, execute remote commands, and manage volumes — safely
              bounded by your prepaid wallet.
            </p>

            <div className="pt-1">
              <McpEndpointCopyBar endpoint={mcpEndpoint} />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/api-keys"
                className={buttonVariants({ variant: "default", size: "default" })}
              >
                Manage MCP Keys
                <ArrowRight className="h-4 w-4" />
              </Link>
              {mcpDocsLink.external ? (
                <a
                  href={mcpDocsLink.href}
                  className={buttonVariants({ variant: "outline", size: "default" })}
                >
                  Read MCP Setup Docs
                </a>
              ) : (
                <Link
                  href={mcpDocsLink.href}
                  className={buttonVariants({ variant: "outline", size: "default" })}
                >
                  Read MCP Setup Docs
                </Link>
              )}
              <a
                href="/llms.txt"
                className={buttonVariants({ variant: "ghost", size: "default" })}
              >
                View llms.txt
              </a>
            </div>
          </div>
        </section>

        {/* Authentication Options */}
        <section className="mt-16" aria-labelledby="mcp-auth-heading">
          <div className="max-w-2xl space-y-2 mb-6">
            <h2
              id="mcp-auth-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Two ways to authenticate
            </h2>
            <p className="text-sm text-zinc-400">
              Use browser-based OAuth 2.1 for zero-config setup, or mint
              personal MCP API keys for editors and headless workflows.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Card className="p-6 space-y-3 border-emerald-500/30 bg-zinc-900/40">
              <div className="flex items-center justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <Badge variant="emerald" className="text-[11px]">
                  Recommended
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-white">
                OAuth 2.1 Auto-Discovery
              </h3>
              <p className="text-sm leading-relaxed text-zinc-400">
                Paste{" "}
                <code className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                  {mcpEndpoint}
                </code>{" "}
                into Claude or Claude Code. Standard{" "}
                <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[11px] text-zinc-300">
                  /.well-known
                </code>{" "}
                metadata handles dynamic client registration and browser sign-in
                automatically — no secrets stored in local config files.
              </p>
            </Card>

            <Card className="p-6 space-y-3 border-zinc-800/90">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
                <KeyRound className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-white">
                Personal MCP API Keys
              </h3>
              <p className="text-sm leading-relaxed text-zinc-400">
                Create personal{" "}
                <code className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">
                  vgpu_live_...
                </code>{" "}
                keys in your dashboard with configurable expiration (7 days to
                never) and instant one-click revocation. Pass via{" "}
                <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[11px] text-zinc-300">
                  Authorization: Bearer
                </code>{" "}
                or{" "}
                <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[11px] text-zinc-300">
                  X-API-Key
                </code>
                .
              </p>
            </Card>
          </div>
        </section>

        {/* Client Setup Tabs */}
        <section className="mt-20" aria-labelledby="mcp-setup-heading">
          <div className="max-w-2xl space-y-2 mb-6">
            <h2
              id="mcp-setup-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Connect in under a minute
            </h2>
            <p className="text-sm text-zinc-400">
              Choose your MCP client below and copy the ready-to-use setup.
            </p>
          </div>

          <McpSetupTabs endpoint={mcpEndpoint} brandName={BRAND.name} />
        </section>

        {/* Built-in Tools Catalog */}
        <section className="mt-20" aria-labelledby="mcp-tools-heading">
          <div className="max-w-2xl space-y-2 mb-8">
            <h2
              id="mcp-tools-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              19 built-in tools across your GPU lifecycle
            </h2>
            <p className="text-sm text-zinc-400">
              Every action is exposed over stateless Streamable HTTP with clear
              schemas so agents know exactly what parameters to pass.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {TOOL_GROUPS.map((group) => {
              const Icon = group.icon;
              return (
                <Card
                  key={group.title}
                  className="p-6 space-y-4 border-zinc-800/90"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-9 w-9 items-center justify-center rounded-lg ${group.accent}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="text-base font-semibold text-white">
                      {group.title}
                    </h3>
                  </div>

                  <ul className="divide-y divide-zinc-800/70">
                    {group.tools.map((tool) => (
                      <li
                        key={tool.name}
                        className="py-2.5 first:pt-0 last:pb-0 space-y-1"
                      >
                        <code className="font-mono text-xs font-semibold text-emerald-300">
                          {tool.name}
                        </code>
                        <p className="text-xs leading-relaxed text-zinc-400">
                          {tool.desc}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Example Agent Prompts */}
        <section className="mt-20" aria-labelledby="mcp-prompts-heading">
          <div className="max-w-2xl space-y-2 mb-6">
            <h2
              id="mcp-prompts-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              What you can ask your agent
            </h2>
            <p className="text-sm text-zinc-400">
              Once connected, just describe what you need in plain English.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {EXAMPLE_PROMPTS.map((prompt) => (
              <Card
                key={prompt}
                className="p-5 flex flex-col gap-3 border-zinc-800/90 bg-zinc-900/30"
              >
                <MessageSquare className="h-4 w-4 text-emerald-400 shrink-0" />
                <p className="text-sm leading-relaxed text-zinc-200">
                  &ldquo;{prompt}&rdquo;
                </p>
              </Card>
            ))}
          </div>
        </section>

        {/* Built-in Safety Guardrails */}
        <section className="mt-20" aria-labelledby="mcp-safety-heading">
          <div className="max-w-2xl space-y-2 mb-6">
            <h2
              id="mcp-safety-heading"
              className="text-xl font-bold tracking-tight text-white sm:text-2xl"
            >
              Designed for safe agent autonomy
            </h2>
            <p className="text-sm text-zinc-400">
              Financial and operational guardrails are enforced server-side on
              every tool call.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <Card className="p-6 space-y-2.5 border-zinc-800/90">
              <Lock className="h-5 w-5 text-emerald-400" />
              <h3 className="text-base font-semibold text-white">
                Hard Prepaid Budget Cap
              </h3>
              <p className="text-sm leading-relaxed text-zinc-400">
                Agents can only spend credits already in your wallet. Running
                pods stop automatically at $0 — never a surprise invoice.
              </p>
            </Card>

            <Card className="p-6 space-y-2.5 border-zinc-800/90">
              <ShieldCheck className="h-5 w-5 text-cyan-400" />
              <h3 className="text-base font-semibold text-white">
                Two-Step Safe Teardown
              </h3>
              <p className="text-sm leading-relaxed text-zinc-400">
                Stopping a pod requires{" "}
                <code className="font-mono text-xs text-zinc-200">
                  prepare_stop
                </code>{" "}
                followed by{" "}
                <code className="font-mono text-xs text-zinc-200">
                  stop_pod
                </code>{" "}
                with a confirmation token to prevent accidental termination.
              </p>
            </Card>

            <Card className="p-6 space-y-2.5 border-zinc-800/90">
              <KeyRound className="h-5 w-5 text-violet-400" />
              <h3 className="text-base font-semibold text-white">
                Instant Key Revocation
              </h3>
              <p className="text-sm leading-relaxed text-zinc-400">
                Set key expiration dates and revoke any personal MCP key or
                OAuth session immediately from your dashboard.
              </p>
            </Card>
          </div>
        </section>

        {/* Bottom CTA */}
        <section
          className="mt-20 text-center"
          aria-labelledby="mcp-cta-heading"
        >
          <Card className="p-8 sm:p-10 border-emerald-500/30 bg-gradient-to-b from-zinc-900/80 to-zinc-950 space-y-4">
            <h2
              id="mcp-cta-heading"
              className="text-2xl font-bold tracking-tight text-white"
            >
              Give your AI agent dedicated NVIDIA GPUs
            </h2>
            <p className="mx-auto max-w-xl text-sm text-zinc-400">
              Create a free account, connect over OAuth 2.1 or a personal MCP
              key, and launch your first pod straight from chat.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <LandingAccountCta
                variant="default"
                size="lg"
                signedOutLabel="Create Free Account"
                signedInLabel="Go to Console"
                showArrow
              />
              <Link
                href="/pricing"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                View Pricing
              </Link>
            </div>
          </Card>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
