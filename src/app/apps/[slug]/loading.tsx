import React from "react";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

export default function DeployAppLoading() {
  return (
    <AppShell>
      <div className="space-y-6">
        <Skeleton className="h-4 w-36 bg-zinc-800/80" />

        <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Skeleton className="h-11 w-11 rounded-xl bg-zinc-800/80 shrink-0" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-56 bg-zinc-800/80" />
              <Skeleton className="h-4 w-80 bg-zinc-800/80" />
              <div className="flex gap-2">
                <Skeleton className="h-5 w-24 rounded-md bg-zinc-800/80" />
                <Skeleton className="h-5 w-28 rounded-md bg-zinc-800/80" />
              </div>
            </div>
          </div>
          <Skeleton className="h-9 w-44 rounded-lg bg-zinc-800/80" />
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <Card className="p-4 flex items-center justify-between">
              <Skeleton className="h-4 w-44 bg-zinc-800/80" />
              <div className="flex gap-2">
                <Skeleton className="h-8 w-36 rounded-lg bg-zinc-800/80" />
                <Skeleton className="h-8 w-40 rounded-lg bg-zinc-800/80" />
              </div>
            </Card>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Card key={i} className="p-4 space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-36 bg-zinc-800/80" />
                      <Skeleton className="h-3 w-24 bg-zinc-800/80" />
                    </div>
                    <Skeleton className="h-6 w-16 bg-zinc-800/80" />
                  </div>
                  <Skeleton className="h-4 w-full bg-zinc-800/80" />
                </Card>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4">
            <Card className="p-5 space-y-4">
              <Skeleton className="h-5 w-36 bg-zinc-800/80" />
              <Skeleton className="h-24 w-full rounded-xl bg-zinc-800/80" />
              <Skeleton className="h-10 w-full rounded-lg bg-zinc-800/80" />
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
