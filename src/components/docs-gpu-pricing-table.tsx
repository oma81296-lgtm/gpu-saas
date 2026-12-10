"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Cpu, RefreshCw } from "lucide-react";
import { formatUsd } from "@/lib/brand";
import { getMainAppHref } from "@/lib/domains";
import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";

interface GpuModelPricingRow {
  gpuModel: string;
  vramPerGpuGb: number;
  minPricePerGpuHr: number;
  maxPricePerGpuHr: number;
  availableGpus: number;
  gpuCounts: number[];
}

function aggregateByModel(nodes: PublicMarketplaceGpuNode[]): GpuModelPricingRow[] {
  const byModel = new Map<
    string,
    {
      gpuModel: string;
      vramPerGpuGb: number;
      minPricePerGpuHr: number;
      maxPricePerGpuHr: number;
      availableGpus: number;
      gpuCounts: Set<number>;
    }
  >();

  for (const node of nodes) {
    const key = node.gpuModel.trim();
    const existing = byModel.get(key);
    if (!existing) {
      byModel.set(key, {
        gpuModel: key,
        vramPerGpuGb: node.vramPerGpuGb,
        minPricePerGpuHr: node.retailPricePerGpuHr,
        maxPricePerGpuHr: node.retailPricePerGpuHr,
        availableGpus: node.availableGpuCount,
        gpuCounts: new Set([node.gpuCount]),
      });
    } else {
      existing.vramPerGpuGb = Math.max(existing.vramPerGpuGb, node.vramPerGpuGb);
      existing.minPricePerGpuHr = Math.min(
        existing.minPricePerGpuHr,
        node.retailPricePerGpuHr
      );
      existing.maxPricePerGpuHr = Math.max(
        existing.maxPricePerGpuHr,
        node.retailPricePerGpuHr
      );
      existing.availableGpus += node.availableGpuCount;
      existing.gpuCounts.add(node.gpuCount);
    }
  }

  return Array.from(byModel.values())
    .map((entry) => ({
      gpuModel: entry.gpuModel,
      vramPerGpuGb: entry.vramPerGpuGb,
      minPricePerGpuHr: entry.minPricePerGpuHr,
      maxPricePerGpuHr: entry.maxPricePerGpuHr,
      availableGpus: entry.availableGpus,
      gpuCounts: Array.from(entry.gpuCounts).sort((a, b) => a - b),
    }))
    .sort((a, b) => a.minPricePerGpuHr - b.minPricePerGpuHr);
}

export function DocsGpuPricingTable() {
  const [rows, setRows] = useState<GpuModelPricingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);

  async function loadPrices(forceRefresh = false) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(forceRefresh ? "/api/gpus?refresh=1" : "/api/gpus", {
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        generatedAt?: string;
        nodes?: PublicMarketplaceGpuNode[];
      };
      setRows(aggregateByModel(data.nodes || []));
      setGeneratedAt(data.generatedAt || null);
    } catch {
      setError("Live GPU rates are temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPrices(false);
  }, []);

  const browseAllHref = getMainAppHref("/browse").href;

  return (
    <div className="not-prose my-6 overflow-hidden rounded-xl border border-fd-border bg-fd-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-fd-border px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-medium text-fd-muted-foreground">
          <span
            className="inline-block h-2 w-2 rounded-full bg-emerald-500"
            aria-hidden="true"
          />
          <span>Live Secure-Tier GPU Rates</span>
          {generatedAt ? (
            <span className="hidden text-fd-muted-foreground/70 sm:inline">
              · Updated {new Date(generatedAt).toLocaleTimeString()}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadPrices(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-fd-border bg-fd-background px-2.5 py-1 text-xs font-medium text-fd-foreground transition-colors hover:bg-fd-accent disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <a
            href={browseAllHref}
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500 hover:underline"
          >
            Browse Inventory
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {loading && rows.length === 0 ? (
        <div className="divide-y divide-fd-border">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-4 px-4 py-3"
            >
              <div className="h-4 w-36 animate-pulse rounded bg-fd-muted" />
              <div className="h-4 w-16 animate-pulse rounded bg-fd-muted" />
              <div className="h-4 w-24 animate-pulse rounded bg-fd-muted" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-start justify-between gap-3 px-4 py-5 sm:flex-row sm:items-center">
          <p className="text-sm text-fd-muted-foreground">
            {error} View real-time hourly rates directly in the GPU Inventory.
          </p>
          <a
            href={browseAllHref}
            className="inline-flex items-center gap-1 rounded-md border border-fd-border bg-fd-background px-3 py-1.5 text-xs font-medium text-fd-foreground hover:bg-fd-accent"
          >
            Open GPU Inventory
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-5 text-sm text-fd-muted-foreground">
          No Secure-tier GPUs are currently available in the live feed. Check{" "}
          <a href={browseAllHref} className="font-medium text-emerald-500 hover:underline">
            Browse GPUs
          </a>{" "}
          shortly for updated inventory.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-fd-border bg-fd-muted/40 text-xs font-medium text-fd-muted-foreground">
                <th className="px-4 py-2.5">GPU Model</th>
                <th className="px-4 py-2.5">VRAM</th>
                <th className="px-4 py-2.5">Configurations</th>
                <th className="px-4 py-2.5">Available</th>
                <th className="px-4 py-2.5 text-right">Starting Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-fd-border">
              {rows.map((row) => {
                const gpuHref = getMainAppHref(
                  `/browse?gpu=${encodeURIComponent(row.gpuModel)}`
                ).href;
                return (
                  <tr
                    key={row.gpuModel}
                    className="transition-colors hover:bg-fd-muted/30"
                  >
                    <td className="px-4 py-3 font-medium text-fd-foreground">
                      <a
                        href={gpuHref}
                        className="inline-flex items-center gap-2 hover:text-emerald-500 hover:underline"
                      >
                        <Cpu className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        <span>{row.gpuModel}</span>
                      </a>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fd-muted-foreground">
                      {row.vramPerGpuGb} GB
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fd-muted-foreground">
                      {row.gpuCounts.map((c) => `${c}×`).join(", ")}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fd-muted-foreground">
                      {row.availableGpus} {row.availableGpus === 1 ? "GPU" : "GPUs"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-500 tabular-nums">
                      {formatUsd(row.minPricePerGpuHr)}
                      <span className="ml-1 text-xs font-normal text-fd-muted-foreground">
                        / GPU / hr
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
