"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/primitives";

export function LaunchGpuButton() {
  const router = useRouter();
  const { user, loading, mfaRequired, refreshProfile } = useAuth();

  const href = user ? "/console" : mfaRequired ? "/mfa-challenge" : "/register";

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
    <Link href={href} onClick={handleClick}>
      <Button size="sm">Launch a GPU</Button>
    </Link>
  );
}
