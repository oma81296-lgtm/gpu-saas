"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

export function LaunchGpuButton({
  className,
  size = "sm",
  label,
}: {
  className?: string;
  size?: "sm" | "default" | "lg";
  label?: string;
}) {
  const router = useRouter();
  const { user, loading, mfaRequired, refreshProfile } = useAuth();

  const href = user ? "/console" : mfaRequired ? "/mfa-challenge" : "/register";
  const resolvedLabel = label ?? (user ? "Go to Console" : "Launch a GPU");

  async function handleClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!loading) return;
    e.preventDefault();
    const status = await refreshProfile();
    if (status === "authenticated") {
      router.push("/console");
    } else if (status === "mfa_required") {
      router.push("/mfa-challenge");
    } else {
      router.push("/register");
    }
  }

  return (
    <Link
      href={href}
      onClick={handleClick}
      className={cn(buttonVariants({ variant: "default", size }), className)}
    >
      {resolvedLabel}
    </Link>
  );
}
