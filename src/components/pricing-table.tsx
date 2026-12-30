"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Cpu, Search } from "lucide-react";
import { formatUsd } from "@/lib/brand";
import { findGpuCatalogEntryByModel } from "@/lib/gpu-catalog";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export interface PricingGpuModelRow {
  gpuModel: string;
  vramPerGpuGb: number;
  minPricePerGpuHr: number;
  maxPricePerGpuHr: number;
  availableGpus: number;
  gpuCounts: number[];
}

type CategoryFilter = "all" | "datacenter" | "rtx";
type SortOption = "price_asc" | "price_desc" | "vram_desc";

const DATACENTER_PATTERNS = ["b200", "h200", "h100", "a100", "l40", "a6000", "l4"];

function isDatacenterGpu(model: string): boolean {
  const lower = model.toLowerCase();
  return DATACENTER_PATTERNS.some((p) => lower.includes(p));
}

function isRtxGpu(model: string): boolean {
  return model.toLowerCase().includes("rtx");
}

export function PricingGpuTable({ rows }: { rows: PricingGpuModelRow[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("price_asc");

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (q && !row.gpuModel.toLowerCase().includes(q)) return false;
        if (category === "datacenter" && !isDatacenterGpu(row.gpuModel)) {
          return false;
        }
        if (category === "rtx" && !isRtxGpu(row.gpuModel)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "price_asc") {
          return a.minPricePerGpuHr - b.minPricePerGpuHr;
        }
        if (sortBy === "price_desc") {
          return b.minPricePerGpuHr - a.minPricePerGpuHr;
        }
        return (
          b.vramPerGpuGb - a.vramPerGpuGb ||
          a.minPricePerGpuHr - b.minPricePerGpuHr
        );
      });
  }, [rows, query, category, sortBy]);

  if (rows.length === 0) {
    return (
      <Card className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-white">
            GPU hourly rates are currently refreshing
          </p>
          <p className="text-xs text-zinc-400">
            Browse the GPU inventory directly to inspect current NVIDIA H100,
            H200, B200, and RTX 4090/5090 availability and per-hour rates.
          </p>
        </div>
        <Link
          href="/browse"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Browse GPUs
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden border-zinc-800/90">
      {/* Filter & Sort Controls */}
      <div className="flex flex-col gap-3 border-b border-zinc-800/80 bg-zinc-900/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: "All GPUs" },
              { key: "datacenter", label: "Datacenter" },
              { key: "rtx", label: "RTX Series" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCategory(tab.key)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                category === tab.key
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-48 sm:flex-initial">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter model..."
              aria-label="Filter GPU model"
              className="h-8 w-full rounded-lg border border-zinc-800 bg-zinc-950/90 pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Sort GPU pricing"
            className="h-8 rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 text-xs text-zinc-200 focus:border-emerald-500/60 focus:outline-none cursor-pointer"
          >
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="vram_desc">VRAM: High to Low</option>
          </select>
        </div>
      </div>

      {/* Pricing Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800/80 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              <th className="px-5 py-3">GPU Model</th>
              <th className="px-4 py-3">VRAM</th>
              <th className="px-4 py-3">Configs</th>
              <th className="px-4 py-3">Available</th>
              <th className="px-4 py-3 text-right">Hourly Rate (per GPU)</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70 text-sm">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-5 py-8 text-center text-xs text-zinc-400"
                >
                  No GPU models match your filter.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setCategory("all");
                    }}
                    className="text-emerald-400 hover:underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const hasRange =
                  row.maxPricePerGpuHr - row.minPricePerGpuHr >= 0.01;
                const catalogEntry = findGpuCatalogEntryByModel(row.gpuModel);
                return (
                  <tr
                    key={row.gpuModel}
                    className="transition-colors hover:bg-zinc-900/50"
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
                        {catalogEntry ? (
                          <Link
                            href={`/gpus/${catalogEntry.slug}`}
                            className="font-semibold text-white hover:text-emerald-300 transition-colors"
                          >
                            {row.gpuModel}
                          </Link>
                        ) : (
                          <span className="font-semibold text-white">
                            {row.gpuModel}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-zinc-300 tabular-nums">
                      {row.vramPerGpuGb} GB
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-zinc-400">
                      {row.gpuCounts.map((c) => `${c}×`).join(", ")}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-zinc-300 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                          aria-hidden="true"
                        />
                        {row.availableGpus}{" "}
                        {row.availableGpus === 1 ? "GPU" : "GPUs"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      <span className="font-semibold text-emerald-400">
                        {formatUsd(row.minPricePerGpuHr)}
                      </span>
                      {hasRange && (
                        <span className="text-xs text-zinc-500">
                          {" "}
                          – {formatUsd(row.maxPricePerGpuHr)}
                        </span>
                      )}
                      <span className="text-[11px] text-zinc-500"> /hr</span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        href={`/browse?gpu=${encodeURIComponent(row.gpuModel)}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
                      >
                        Deploy
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
