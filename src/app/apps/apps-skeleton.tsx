import React from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

export function AppsGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i} className="p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-xl bg-zinc-800/80" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-40 bg-zinc-800/80" />
                  <Skeleton className="h-3 w-24 bg-zinc-800/80" />
                </div>
              </div>
              <Skeleton className="h-5 w-20 rounded-full bg-zinc-800/80" />
            </div>
            <Skeleton className="h-10 w-full bg-zinc-800/80" />
            <div className="flex gap-2">
              <Skeleton className="h-6 w-24 rounded-md bg-zinc-800/80" />
              <Skeleton className="h-6 w-24 rounded-md bg-zinc-800/80" />
            </div>
          </div>
          <div className="pt-4 border-t border-zinc-800/80 flex items-center justify-between gap-3">
            <div className="space-y-1">
              <Skeleton className="h-4 w-24 bg-zinc-800/80" />
              <Skeleton className="h-3 w-32 bg-zinc-800/80" />
            </div>
            <Skeleton className="h-9 w-28 rounded-lg bg-zinc-800/80" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function AppsPageSkeleton() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-7 w-40 bg-zinc-800/80" />
              <Skeleton className="h-5 w-20 rounded-full bg-zinc-800/80" />
            </div>
            <Skeleton className="h-4 w-80 bg-zinc-800/80" />
          </div>
          <Skeleton className="h-9 w-48 rounded-lg bg-zinc-800/80" />
        </div>

        <Card className="p-4">
          <Skeleton className="h-9 w-full max-w-md rounded-lg bg-zinc-800/80" />
        </Card>

        <AppsGridSkeleton />
      </div>
    </AppShell>
  );
}
