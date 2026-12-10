import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Gauge,
  Lock,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { CUSTOM_DOCKER_ENABLED } from "@/lib/features";
import { cn } from "@/lib/utils";

const TRUST_SIGNALS = [
  { icon: Gauge, label: "Per-second metering" },
  { icon: Lock, label: "Auto-stop at $0" },
  { icon: Terminal, label: "Root SSH & MCP" },
  { icon: ShieldCheck, label: "Dedicated Secure-tier" },
] as const;

export function LandingHero() {
  return (
    <section
      aria-label="Hero"
      className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 sm:pt-10 lg:px-8"
    >
      <div className="relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-950 shadow-2xl shadow-black/20">
        {/* 1. Bespoke GPU Hardware Backdrop Image (balanced across full content width) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/hero-gpu-bg.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-50 contrast-110 dark:opacity-70 dark:contrast-100 transition-opacity duration-500"
        />

        {/* 2. Balanced Contrast Scrim (keeps hardware crisp while preserving text readability) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-zinc-950/85 via-zinc-950/60 to-zinc-950/20 dark:from-zinc-950/90 dark:via-zinc-950/65 dark:to-zinc-950/25"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-950/75 via-transparent to-zinc-950/20"
        />

        {/* 3. Subtle Architectural Dot Grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.18] dark:opacity-[0.16]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, var(--color-zinc-700) 1px, transparent 0)",
            backgroundSize: "32px 32px",
          }}
        />

        {/* 4. Animated Ambient Hardware Glow Orbs */}
        <div
          aria-hidden="true"
          className="animate-volt-orb pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="animate-volt-orb pointer-events-none absolute -bottom-24 right-1/6 h-80 w-80 rounded-full bg-cyan-500/12 blur-3xl"
          style={{ animationDelay: "3s" }}
        />

        {/* 5. Animated Data-Bus Shimmer Line along Bottom Edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px overflow-hidden"
        >
          <div className="animate-volt-beam-x h-full w-1/3 bg-gradient-to-r from-transparent via-emerald-400/80 to-transparent" />
        </div>

        {/* Main Hero Content */}
        <div className="relative px-6 py-16 sm:px-10 sm:py-20 lg:px-14 lg:py-24">
          <div className="max-w-2xl space-y-7">
            {/* Live Status Pill */}
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300 backdrop-blur-sm">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              <span>Dedicated Secure-Tier NVIDIA Silicon</span>
              <span className="text-emerald-500/50">•</span>
              <span className="font-mono text-[11px] text-emerald-200">
                Per-Second Billing
              </span>
            </div>

            {/* Display Headline */}
            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]">
              Deploy High-Reliability{" "}
              <span className="animate-volt-shimmer bg-gradient-to-r from-emerald-400 via-cyan-300 to-emerald-400 bg-clip-text text-transparent">
                NVIDIA GPUs
              </span>{" "}
              in Seconds
            </h1>

            {/* Value Proposition */}
            <p className="max-w-xl text-base leading-relaxed text-zinc-300 sm:text-lg">
              Spin up isolated H100, H200, B200, and RTX 4090/5090 full-host
              pods with PyTorch, JupyterLab, vLLM,{" "}
              {CUSTOM_DOCKER_ENABLED
                ? "and Ollama—or your own Docker image—"
                : "CUDA, and Ollama—"}
              backed by persistent volumes, native MCP &amp; REST APIs, and
              strict prepaid credit controls.
            </p>

            {/* Primary CTAs */}
            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <Link
                href="/browse"
                className={cn(
                  buttonVariants({ variant: "default", size: "lg" }),
                  "shadow-lg shadow-emerald-500/20"
                )}
              >
                <span>Browse Live GPUs</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "border-zinc-700/90 bg-zinc-900/70 backdrop-blur-sm hover:border-emerald-500/50"
                )}
              >
                Create Free Account
              </Link>
            </div>

            {/* Hardware & Billing Trust Strip */}
            <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 border-t border-zinc-800/80 pt-6 sm:flex sm:flex-wrap sm:items-center sm:gap-x-6">
              {TRUST_SIGNALS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
