import React, { useId } from "react";
import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export interface BrandMarkProps extends React.SVGProps<SVGSVGElement> {
  /** Render using currentColor instead of the emerald-to-cyan brand gradient. */
  monochrome?: boolean;
}

/**
 * VoltGPU "Silicon Spark" geometric SVG mark (GPU die + lightning core).
 * Uses explicit brand CSS tokens from globals.css for crisp hex dark/light colors.
 */
export function BrandMark({
  className,
  monochrome = false,
  ...props
}: BrandMarkProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `voltgpu-spark-${uid}`;
  const frameStroke = monochrome
    ? "currentColor"
    : "var(--brand-frame, #10b981)";

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      {...props}
    >
      {!monochrome && (
        <defs>
          <linearGradient
            id={gradId}
            x1="11"
            y1="9"
            x2="21"
            y2="23"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="var(--brand-bolt-1, #34d399)" />
            <stop offset="1" stopColor="var(--brand-bolt-2, #22d3ee)" />
          </linearGradient>
        </defs>
      )}
      <rect
        x="7"
        y="7"
        width="18"
        height="18"
        rx="4"
        stroke={frameStroke}
        strokeWidth="2.2"
      />
      <path
        d="M12.5 3.5V6.5M19.5 3.5V6.5M12.5 25.5V28.5M19.5 25.5V28.5M3.5 12.5H6.5M3.5 19.5H6.5M25.5 12.5H28.5M25.5 19.5H28.5"
        stroke={frameStroke}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M17.3 10L12.4 16.8H16L14.7 22L19.6 15.2H16L17.3 10Z"
        fill={monochrome ? "currentColor" : `url(#${gradId})`}
      />
    </svg>
  );
}

/**
 * Two-tone brand wordmark (e.g. "Volt" in white + "GPU" in emerald).
 * Gracefully renders custom NEXT_PUBLIC_BRAND_NAME values as well.
 */
export function BrandWordmark({ className }: { className?: string }) {
  const name = BRAND.name;
  const hasGpuSuffix = name.length > 3 && name.endsWith("GPU");

  return (
    <span className={cn("truncate font-bold tracking-tight text-white", className)}>
      {hasGpuSuffix ? (
        <>
          {name.slice(0, -3)}
          <span className="text-emerald-400">GPU</span>
        </>
      ) : (
        name
      )}
    </span>
  );
}

const SIZE_STYLES = {
  xs: {
    gap: "gap-1.5",
    mark: "size-5!",
    text: "text-sm",
  },
  sm: {
    gap: "gap-2",
    mark: "size-6!",
    text: "text-sm",
  },
  md: {
    gap: "gap-2",
    mark: "size-7!",
    text: "text-base",
  },
  lg: {
    gap: "gap-2.5",
    mark: "size-8!",
    text: "text-lg",
  },
} as const;

export interface BrandLogoProps {
  size?: keyof typeof SIZE_STYLES;
  href?: string | null;
  showWordmark?: boolean;
  subtitle?: string;
  suffix?: React.ReactNode;
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
}

/**
 * Reusable VoltGPU brand lockup (standalone Silicon Spark mark + two-tone wordmark).
 * Renders a Next.js Link when `href` is provided, or an inline span otherwise.
 */
export function BrandLogo({
  size = "md",
  href,
  showWordmark = true,
  subtitle,
  suffix,
  className,
  markClassName,
  wordmarkClassName,
}: BrandLogoProps) {
  const styles = SIZE_STYLES[size];

  const content = (
    <>
      <BrandMark
        className={cn(
          "transition-transform",
          styles.mark,
          href && "group-hover:scale-105",
          markClassName
        )}
      />
      {showWordmark && (
        <span
          className={cn(
            subtitle ? "grid flex-1 text-left leading-tight" : "inline-flex items-center gap-2",
            wordmarkClassName
          )}
        >
          <BrandWordmark className={subtitle ? "text-sm" : styles.text} />
          {subtitle && (
            <span className="truncate text-[11px] font-medium text-emerald-400">
              {subtitle}
            </span>
          )}
          {suffix}
        </span>
      )}
    </>
  );

  const wrapperClass = cn(
    "inline-flex items-center font-semibold group",
    styles.gap,
    className
  );

  if (href) {
    return (
      <Link href={href} className={wrapperClass}>
        {content}
      </Link>
    );
  }

  return <span className={wrapperClass}>{content}</span>;
}
