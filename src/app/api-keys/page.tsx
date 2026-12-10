"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity,
  Calendar,
  Check,
  Clock,
  Copy,
  KeySquare,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { PublicApiKey } from "@/lib/api-keys";
import { BRAND } from "@/lib/brand";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { Badge, Button, Card, Input, Label } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

const MAX_API_KEYS = 10;

const EXPIRY_OPTIONS = [
  { short: "7d", label: "7 days", value: "7" },
  { short: "30d", label: "30 days", value: "30" },
  { short: "90d", label: "90 days", value: "90", recommended: true },
  { short: "1y", label: "1 year", value: "365" },
  { short: "Never", label: "Never expires", value: "never" },
] as const;

export default function ApiKeysPage() {
  const { user, loading: authLoading, authFetch } = useAuth();
  const [keys, setKeys] = useState<PublicApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [expiresIn, setExpiresIn] = useState<string>("90");
  const [saving, setSaving] = useState(false);
  const [newlyCreatedSecret, setNewlyCreatedSecret] = useState<string | null>(
    null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const fetchKeys = useCallback(async () => {
    const res = await authFetch("/api/api-keys");
    const data = (await res.json().catch(() => ({}))) as {
      keys?: PublicApiKey[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Failed to load API keys");
    }
    return data.keys || [];
  }, [authFetch]);

  const loadKeys = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    try {
      const nextKeys = await fetchKeys();
      setKeys(nextKeys);
      setNowMs(Date.now());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to load API keys";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [user, fetchKeys]);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    fetchKeys()
      .then((nextKeys) => {
        if (cancelled) return;
        setKeys(nextKeys);
        setNowMs(Date.now());
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load API keys";
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, fetchKeys]);

  async function handleCopy(text: string, id: string, label = "Copied!") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success(label);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Key name cannot be empty");
      return;
    }
    if (keys.length >= MAX_API_KEYS) {
      toast.error(
        `Maximum of ${MAX_API_KEYS} active API keys allowed. Revoke an unused key first.`
      );
      return;
    }

    setSaving(true);
    try {
      const expiresInDays =
        expiresIn === "never" ? null : Number.parseInt(expiresIn, 10);
      const res = await authFetch("/api/api-keys", {
        method: "POST",
        body: JSON.stringify({
          name: trimmedName,
          expiresInDays,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        key?: PublicApiKey;
        secret?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to create API key");
      if (data.secret) {
        setNewlyCreatedSecret(data.secret);
      }
      toast.success("API key created! Copy it now — it won't be shown again.");
      setName("");
      if (data.key) {
        setKeys((prev) => [data.key!, ...prev]);
        setNowMs(Date.now());
        setLoadError(null);
      } else {
        await loadKeys();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create key");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(key: PublicApiKey) {
    setConfirmRevokeId(null);
    setEditingId(key.$id);
    setEditName(key.name);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditName("");
  }

  async function handleUpdate(id: string) {
    const trimmed = editName.trim();
    if (!trimmed) {
      toast.error("Key label cannot be empty");
      return;
    }

    setUpdatingId(id);
    try {
      const res = await authFetch(`/api/api-keys/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        key?: PublicApiKey;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to update API key");
      if (data.key) {
        setKeys((prev) => prev.map((k) => (k.$id === id ? data.key! : k)));
      }
      toast.success("API key updated.");
      cancelEdit();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleRevoke(id: string) {
    setRevokingId(id);
    try {
      const res = await authFetch(`/api/api-keys/${id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to revoke API key");
      toast.success("API key revoked.");
      setKeys((prev) => prev.filter((k) => k.$id !== id));
      setConfirmRevokeId((prev) => (prev === id ? null : prev));
      if (editingId === id) {
        cancelEdit();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Revoke failed");
    } finally {
      setRevokingId(null);
    }
  }

  const atKeyLimit = keys.length >= MAX_API_KEYS;
  const expiredCount = keys.filter(
    (k) => k.expires_at !== null && new Date(k.expires_at).getTime() <= nowMs
  ).length;

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            API Keys
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Create and manage personal API keys for the {BRAND.name} Remote MCP
            server.
          </p>
        </div>

        {authLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="p-6 space-y-4 lg:col-span-5">
              <Skeleton className="h-5 w-40 bg-zinc-800/80" />
              <Skeleton className="h-9 w-full bg-zinc-800/80" />
              <Skeleton className="h-10 w-full bg-zinc-800/80" />
              <Skeleton className="h-9 w-36 rounded-lg bg-zinc-800/80" />
            </Card>
            <div className="space-y-3 lg:col-span-7">
              {Array.from({ length: 2 }).map((_, i) => (
                <Card key={i} className="p-5 space-y-3">
                  <Skeleton className="h-4 w-44 bg-zinc-800/80" />
                  <Skeleton className="h-8 w-full bg-zinc-800/80" />
                </Card>
              ))}
            </div>
          </div>
        ) : !user ? (
          <Card className="relative overflow-hidden p-12 text-center">
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-cyan-500/[0.04] to-transparent" />
            <div className="relative mx-auto flex max-w-sm flex-col items-center space-y-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-cyan-400">
                <Lock className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-white">
                  Sign in to manage API keys
                </h2>
                <p className="text-sm text-zinc-400">
                  Mint personal keys to connect your MCP clients and AI agents.
                </p>
              </div>
              <Link href="/login">
                <Button size="sm">Sign in</Button>
              </Link>
            </div>
          </Card>
        ) : (
          <div className="space-y-6">
            {/* One-Time Secret Vault Reveal */}
            {newlyCreatedSecret && (
              <Card className="relative overflow-hidden border-amber-500/40 bg-gradient-to-br from-amber-500/12 via-zinc-950/95 to-zinc-950 p-5 space-y-4 shadow-[0_0_40px_-15px_rgba(245,158,11,0.35)]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-400">
                      <ShieldAlert className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-amber-200">
                          Copy your new API key now
                        </span>
                        <Badge variant="amber" className="text-[10px]">
                          Shown once
                        </Badge>
                      </div>
                      <p className="text-xs text-amber-200/75 mt-0.5">
                        Store it safely in a password manager or paste it into
                        your MCP client. For security, we never display the full
                        secret again.
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setNewlyCreatedSecret(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                    Dismiss
                  </Button>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center rounded-xl border border-amber-500/30 bg-zinc-950/90 px-3.5 py-2.5">
                  <code className="flex-1 font-mono text-xs text-emerald-300 break-all select-all">
                    {newlyCreatedSecret}
                  </code>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void handleCopy(
                        newlyCreatedSecret,
                        "new-secret",
                        "API key copied!"
                      )
                    }
                  >
                    {copiedId === "new-secret" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === "new-secret" ? "Copied" : "Copy Key"}
                  </Button>
                </div>
              </Card>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Left Column: Mint Key Studio */}
              <div className="space-y-4 lg:col-span-5 lg:sticky lg:top-6">
                <Card className="relative overflow-hidden p-0">
                  <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400/70 via-emerald-400/60 to-transparent" />
                  <form onSubmit={handleCreate} className="p-5 sm:p-6 space-y-5">
                    <div className="space-y-1">
                      <h2 className="text-sm font-semibold text-white">
                        Mint New API Key
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Give your key a recognizable name and choose how long it
                        remains valid.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="keyLabel">Key Name</Label>
                      <Input
                        id="keyLabel"
                        required
                        maxLength={100}
                        disabled={atKeyLimit || saving}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. Claude Desktop, Cursor, Windsurf"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label>Expiration</Label>
                        <span className="text-[11px] text-zinc-500">
                          {
                            EXPIRY_OPTIONS.find((o) => o.value === expiresIn)
                              ?.label
                          }
                        </span>
                      </div>
                      <div
                        className="grid grid-cols-5 gap-1.5"
                        role="radiogroup"
                        aria-label="API key expiration"
                      >
                        {EXPIRY_OPTIONS.map((opt) => {
                          const selected = expiresIn === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              disabled={atKeyLimit || saving}
                              onClick={() => setExpiresIn(opt.value)}
                              className={`relative rounded-lg border px-2 py-2 text-xs font-medium transition-all disabled:opacity-50 ${
                                selected
                                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300 shadow-[0_0_16px_-6px_rgba(16,185,129,0.6)]"
                                  : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                              }`}
                            >
                              {opt.short}
                              {"recommended" in opt && opt.recommended && (
                                <span
                                  className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-zinc-950"
                                  title="Recommended"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Button
                        type="submit"
                        size="sm"
                        disabled={saving || atKeyLimit}
                        className="w-full"
                      >
                        {saving ? (
                          <Sparkles className="h-4 w-4 animate-pulse" />
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                        {saving ? "Generating Token..." : "Create API Key"}
                      </Button>
                      {atKeyLimit && (
                        <p className="text-center text-xs text-amber-400">
                          Limit reached ({MAX_API_KEYS}/{MAX_API_KEYS}). Revoke
                          an unused or expired key to mint another.
                        </p>
                      )}
                    </div>
                  </form>
                </Card>
              </div>

              {/* Right Column: Active Keys Vault */}
              <div className="space-y-3 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-white">
                      Active API Keys
                    </h2>
                    <Badge
                      variant={atKeyLimit ? "amber" : "default"}
                      className="text-[11px] tabular-nums"
                    >
                      {keys.length}/{MAX_API_KEYS}
                    </Badge>
                  </div>
                  {expiredCount > 0 && (
                    <span className="text-xs text-amber-400/90">
                      {expiredCount} expired &mdash; revoke to free{" "}
                      {expiredCount === 1 ? "a slot" : "slots"}
                    </span>
                  )}
                </div>

                {loading ? (
                  Array.from({ length: 2 }).map((_, i) => (
                    <Card key={i} className="p-5 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 flex-1">
                          <Skeleton className="h-10 w-10 rounded-xl bg-zinc-800/80" />
                          <div className="space-y-2 flex-1">
                            <Skeleton className="h-4 w-44 bg-zinc-800/80" />
                            <Skeleton className="h-3 w-56 bg-zinc-800/80" />
                          </div>
                        </div>
                        <Skeleton className="h-8 w-24 rounded-lg bg-zinc-800/80" />
                      </div>
                      <Skeleton className="h-8 w-full rounded-lg bg-zinc-800/80" />
                    </Card>
                  ))
                ) : loadError ? (
                  <Card className="p-10 text-center space-y-3 border-red-500/25">
                    <p className="text-sm text-red-400">{loadError}</p>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void loadKeys()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </Button>
                  </Card>
                ) : keys.length === 0 ? (
                  <Card className="border-dashed border-zinc-800 bg-zinc-900/30 p-12 text-center">
                    <div className="mx-auto flex max-w-xs flex-col items-center space-y-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-500">
                        <KeySquare className="h-5 w-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-zinc-200">
                          No API keys minted yet
                        </p>
                        <p className="text-xs text-zinc-500">
                          Create your first key on the left to connect your MCP
                          client or AI agent.
                        </p>
                      </div>
                    </div>
                  </Card>
                ) : (
                  keys.map((k) => {
                    const isEditing = editingId === k.$id;
                    const isConfirmingRevoke = confirmRevokeId === k.$id;
                    const isRevoking = revokingId === k.$id;
                    const expiresAtMs = k.expires_at
                      ? new Date(k.expires_at).getTime()
                      : null;
                    const isExpired =
                      expiresAtMs !== null && expiresAtMs <= nowMs;
                    const isExpiringSoon =
                      expiresAtMs !== null &&
                      !isExpired &&
                      expiresAtMs - nowMs < 7 * 24 * 60 * 60 * 1000;

                    return (
                      <Card
                        key={k.$id}
                        className={`relative overflow-hidden p-4 sm:p-5 space-y-3.5 transition-colors duration-200 ${
                          isExpired
                            ? "border-red-500/25 bg-zinc-900/40"
                            : "hover:border-cyan-500/30"
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                                isExpired
                                  ? "border-red-500/25 bg-red-500/10 text-red-400"
                                  : isExpiringSoon
                                    ? "border-amber-500/25 bg-amber-500/10 text-amber-400"
                                    : "border-cyan-500/20 bg-cyan-500/10 text-cyan-400"
                              }`}
                            >
                              <KeySquare className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-white truncate">
                                  {k.name}
                                </span>
                                {isExpired ? (
                                  <Badge variant="red" className="text-[10px]">
                                    Expired
                                  </Badge>
                                ) : isExpiringSoon ? (
                                  <Badge
                                    variant="amber"
                                    className="text-[10px]"
                                  >
                                    <Clock className="h-2.5 w-2.5" />
                                    Expires{" "}
                                    {new Date(
                                      k.expires_at!
                                    ).toLocaleDateString()}
                                  </Badge>
                                ) : k.expires_at ? (
                                  <Badge
                                    variant="emerald"
                                    className="text-[10px]"
                                  >
                                    Expires{" "}
                                    {new Date(
                                      k.expires_at
                                    ).toLocaleDateString()}
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="default"
                                    className="text-[10px]"
                                  >
                                    Never expires
                                  </Badge>
                                )}
                              </div>

                              {/* Masked Token Chip */}
                              <div className="inline-flex items-center rounded-md border border-zinc-800/90 bg-zinc-950/90 px-2.5 py-1 font-mono text-xs text-zinc-300">
                                <span className="text-emerald-300">
                                  {k.key_prefix}
                                </span>
                                <span className="text-zinc-600 select-none">
                                  ••••••••••••
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isConfirmingRevoke ? (
                              <>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  disabled={isRevoking}
                                  onClick={() => void handleRevoke(k.$id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {isRevoking
                                    ? "Revoking..."
                                    : "Confirm Revoke"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={isRevoking}
                                  onClick={() => setConfirmRevokeId(null)}
                                >
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <>
                                {!isEditing && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={isRevoking}
                                    onClick={() => startEdit(k)}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    Rename
                                  </Button>
                                )}
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  disabled={isRevoking}
                                  onClick={() => {
                                    if (isEditing) cancelEdit();
                                    setConfirmRevokeId(k.$id);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Revoke
                                </Button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Metadata Footer */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-zinc-800/70 pt-3 text-xs text-zinc-500">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="h-3 w-3" />
                            Created{" "}
                            {new Date(k.$createdAt).toLocaleDateString()}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Activity className="h-3 w-3" />
                            {k.last_used_at
                              ? `Last used ${new Date(
                                  k.last_used_at
                                ).toLocaleString()}`
                              : "Never used"}
                          </span>
                        </div>

                        {isEditing && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleUpdate(k.$id);
                            }}
                            className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 sm:flex-row sm:items-end"
                          >
                            <div className="space-y-1 flex-1">
                              <Label htmlFor={`edit-name-${k.$id}`}>
                                Rename API Key
                              </Label>
                              <Input
                                id={`edit-name-${k.$id}`}
                                autoFocus
                                maxLength={100}
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Escape") cancelEdit();
                                }}
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                type="submit"
                                size="sm"
                                disabled={updatingId === k.$id}
                              >
                                <Check className="h-3.5 w-3.5" />
                                {updatingId === k.$id ? "Saving..." : "Save"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={updatingId === k.$id}
                                onClick={cancelEdit}
                              >
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                            </div>
                          </form>
                        )}
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
