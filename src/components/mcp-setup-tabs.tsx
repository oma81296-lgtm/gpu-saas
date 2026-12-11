"use client";

import React, { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type ClientTab = "claude" | "cursor" | "claude-code" | "generic";

export function McpEndpointCopyBar({ endpoint }: { endpoint: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3.5 py-2 font-mono text-xs text-zinc-200">
      <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-sans font-semibold">
        Endpoint
      </span>
      <span className="text-zinc-700" aria-hidden="true">
        |
      </span>
      <code className="truncate text-emerald-300">{endpoint}</code>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? "Copied MCP endpoint" : "Copy MCP endpoint"}
        className="ml-1 inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-[11px] font-sans font-medium text-zinc-300 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-emerald-400" />
            <span className="text-emerald-300">Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}

export function McpSetupTabs({
  endpoint,
  brandName,
}: {
  endpoint: string;
  brandName: string;
}) {
  const [activeTab, setActiveTab] = useState<ClientTab>("claude");
  const [copied, setCopied] = useState(false);

  const serverSlug = brandName.toLowerCase().replace(/[^a-z0-9]+/g, "");

  const tabs: Array<{
    key: ClientTab;
    label: string;
    subtitle: string;
    filename: string;
    code: string;
  }> = [
    {
      key: "claude",
      label: "Claude.ai / Desktop",
      subtitle:
        "Add as a Custom Connector in Claude Settings → Connectors using OAuth 2.1 (no API key required).",
      filename: "Remote MCP Connector URL",
      code: `# In Claude Settings → Connectors → Add custom connector:
Name: ${brandName}
Remote MCP server URL: ${endpoint}

# Click "Connect" and approve access in the browser OAuth prompt.`,
    },
    {
      key: "cursor",
      label: "Cursor",
      subtitle:
        "Add to your project's .cursor/mcp.json or global ~/.cursor/mcp.json. Supports OAuth 2.1 or a personal MCP API key.",
      filename: ".cursor/mcp.json",
      code: `{
  "mcpServers": {
    "${serverSlug}": {
      "url": "${endpoint}",
      "headers": {
        "Authorization": "Bearer vgpu_live_your_api_key"
      }
    }
  }
}`,
    },
    {
      key: "claude-code",
      label: "Claude Code",
      subtitle:
        "Register the stateless Streamable HTTP server directly from your terminal.",
      filename: "Terminal",
      code: `# Add via Streamable HTTP transport (OAuth 2.1 auto-discovered)
claude mcp add --transport http ${serverSlug} ${endpoint}

# Or with a personal MCP API key
claude mcp add --transport http ${serverSlug} ${endpoint} \\
  --header "Authorization: Bearer vgpu_live_your_api_key"`,
    },
    {
      key: "generic",
      label: "Generic MCP Client",
      subtitle:
        "Any client supporting the MCP Streamable HTTP specification can connect with OAuth 2.1, Authorization: Bearer, or X-API-Key.",
      filename: "mcp-config.json",
      code: `{
  "transport": "streamable-http",
  "url": "${endpoint}",
  "headers": {
    "X-API-Key": "vgpu_live_your_api_key"
  }
}`,
    },
  ];

  const current = tabs.find((t) => t.key === activeTab) ?? tabs[0];

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(current.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <Card className="overflow-hidden border-zinc-800/90">
      {/* Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900/40 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {tabs.map((tab) => {
            const isActive = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.key);
                  setCopied(false);
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  isActive
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? "Copied configuration" : "Copy configuration"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy snippet</span>
            </>
          )}
        </button>
      </div>

      {/* Instructions & Code */}
      <div className="p-5 sm:p-6 space-y-4">
        <p className="text-sm text-zinc-400">{current.subtitle}</p>
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-mono text-xs text-zinc-300 overflow-x-auto">
          <div className="mb-3 flex items-center gap-2 border-b border-zinc-800/80 pb-2 text-[11px] text-zinc-500">
            <Terminal className="h-3.5 w-3.5 text-emerald-400" />
            <span>{current.filename}</span>
          </div>
          <pre className="leading-relaxed">
            <code>{current.code}</code>
          </pre>
        </div>
      </div>
    </Card>
  );
}
