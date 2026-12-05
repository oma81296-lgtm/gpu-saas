import React from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

export function BrowseGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i} className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-2">
                <Skeleton className="h-4 w-32 bg-zinc-800/80" />
                <Skeleton className="h-3 w-24 bg-zinc-800/80" />
              </div>
              <Skeleton className="h-6 w-16 bg-zinc-800/80" />
            </div>
            <div className="grid grid-cols-4 gap-2 rounded-lg border border-zinc-800/80 p-2.5">
              <Skeleton className="h-8 w-full bg-zinc-800/80" />
              <Skeleton className="h-8 w-full bg-zinc-800/80" />
              <Skeleton className="h-8 w-full bg-zinc-800/80" />
              <Skeleton className="h-8 w-full bg-zinc-800/80" />
            </div>
            <div className="flex gap-1.5">
              <Skeleton className="h-5 w-16 bg-zinc-800/80" />
              <Skeleton className="h-5 w-20 bg-zinc-800/80" />
            </div>
          </div>
          <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between">
            <Skeleton className="h-3 w-24 bg-zinc-800/80" />
            <Skeleton className="h-8 w-20 rounded-lg bg-zinc-800/80" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function BrowsePageSkeleton() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-7 w-40 bg-zinc-800/80" />
              <Skeleton className="h-5 w-20 rounded-full bg-zinc-800/80" />
            </div>
            <Skeleton className="h-4 w-64 bg-zinc-800/80" />
          </div>
          <Skeleton className="h-9 w-48 rounded-lg bg-zinc-800/80" />
        </div>

        <Card className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full rounded-lg bg-zinc-800/80" />
            ))}
          </div>
        </Card>

        <BrowseGridSkeleton />
      </div>
    </AppShell>
  );
}
