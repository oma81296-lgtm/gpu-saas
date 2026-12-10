"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Calendar,
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
import type { SshKeyDoc } from "@/lib/appwrite/config";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Textarea,
} from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

const SSH_PUBLIC_KEY_REGEX =
  /^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com)\s+[A-Za-z0-9+/=]+/;

const KEYGEN_CMD = 'ssh-keygen -t ed25519 -C "gpu-pod"';

function detectKeyAlgorithm(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (trimmed.startsWith("ssh-ed25519 ")) return "ED25519";
  if (trimmed.startsWith("sk-ssh-ed25519@openssh.com ")) return "SK-ED25519";
  if (trimmed.startsWith("ssh-rsa ")) return "RSA";
  if (trimmed.startsWith("ssh-dss ")) return "DSA";
  if (trimmed.startsWith("ecdsa-sha2-nistp256 ")) return "ECDSA-256";
  if (trimmed.startsWith("ecdsa-sha2-nistp384 ")) return "ECDSA-384";
  if (trimmed.startsWith("ecdsa-sha2-nistp521 ")) return "ECDSA-521";
  return null;
}

export default function SshKeysPage() {
  const { user, loading: authLoading, authFetch } = useAuth();
  const [keys, setKeys] = useState<SshKeyDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const fetchKeys = useCallback(async () => {
    const res = await authFetch("/api/ssh-keys");
    const data = (await res.json().catch(() => ({}))) as {
      keys?: SshKeyDoc[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Failed to load SSH keys");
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
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to load SSH keys";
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
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load SSH keys";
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

  async function handleCopy(text: string, id: string, label: string) {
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

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedKey = publicKey.trim();

    if (!trimmedName) {
      toast.error("Key label cannot be empty");
      return;
    }
    if (trimmedKey.length < 20 || !SSH_PUBLIC_KEY_REGEX.test(trimmedKey)) {
      toast.error(
        "Must be a valid OpenSSH public key (e.g. ssh-ed25519 AAAA...)"
      );
      return;
    }

    setSaving(true);
    try {
      const res = await authFetch("/api/ssh-keys", {
        method: "POST",
        body: JSON.stringify({ name: trimmedName, publicKey: trimmedKey }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        key?: SshKeyDoc;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to add SSH key");
      toast.success("SSH key saved!");
      setName("");
      setPublicKey("");
      if (data.key) {
        setKeys((prev) => [data.key!, ...prev]);
        setLoadError(null);
      } else {
        await loadKeys();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save key");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      const res = await authFetch(`/api/ssh-keys/${id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to delete SSH key");
      toast.success("SSH key removed.");
      setKeys((prev) => prev.filter((k) => k.$id !== id));
      setConfirmDeleteId((prev) => (prev === id ? null : prev));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeletingId(null);
    }
  }

  const trimmedDraftKey = publicKey.trim();
  const detectedAlgo = detectKeyAlgorithm(trimmedDraftKey);
  const isDraftKeyValid =
    trimmedDraftKey.length >= 20 && SSH_PUBLIC_KEY_REGEX.test(trimmedDraftKey);

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            SSH Keys
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Inject your public SSH keys into pods on launch for instant terminal
            access.
          </p>
        </div>

        {authLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="p-6 space-y-4 lg:col-span-5">
              <Skeleton className="h-5 w-36 bg-zinc-800/80" />
              <Skeleton className="h-9 w-full bg-zinc-800/80" />
              <Skeleton className="h-24 w-full bg-zinc-800/80" />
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
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-emerald-500/[0.04] to-transparent" />
            <div className="relative mx-auto flex max-w-sm flex-col items-center space-y-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-emerald-400">
                <Lock className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-white">
                  Sign in to manage SSH keys
                </h2>
                <p className="text-sm text-zinc-400">
                  Add your public keys once and connect to any GPU pod over SSH
                  immediately.
                </p>
              </div>
              <Link href="/login">
                <Button size="sm">Sign in</Button>
              </Link>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
            {/* Left Column: Add Key Studio */}
            <div className="space-y-4 lg:col-span-5 lg:sticky lg:top-6">
              <Card className="relative overflow-hidden p-0">
                <div className="h-[2px] w-full bg-gradient-to-r from-emerald-500/70 via-cyan-400/60 to-transparent" />
                <form onSubmit={handleAdd} className="p-5 sm:p-6 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-white">
                      Add Public Key
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Supports Ed25519, RSA, ECDSA, and hardware security keys.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="keyName">Key Label</Label>
                    <Input
                      id="keyName"
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="MacBook Pro — ed25519"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="pubKey">Public Key</Label>
                      {trimmedDraftKey.length > 0 && (
                        <Badge
                          variant={isDraftKeyValid ? "emerald" : "amber"}
                          className="text-[10px] py-0"
                        >
                          {isDraftKeyValid && detectedAlgo
                            ? `${detectedAlgo} • Valid`
                            : "Incomplete key"}
                        </Badge>
                      )}
                    </div>
                    <Textarea
                      id="pubKey"
                      required
                      maxLength={4096}
                      rows={4}
                      value={publicKey}
                      onChange={(e) => setPublicKey(e.target.value)}
                      placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI..."
                      className="font-mono text-xs leading-relaxed"
                    />
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving}
                    className="w-full"
                  >
                    <Plus className="h-4 w-4" />
                    {saving ? "Saving Key..." : "Add SSH Key"}
                  </Button>
                </form>
              </Card>

              {/* Quick Keygen Helper */}
              <Card className="p-4 space-y-2.5 bg-zinc-950/70 border-zinc-800/80">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                  <Terminal className="h-3.5 w-3.5 text-cyan-400" />
                  Need a fresh key pair?
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950 px-3 py-2">
                  <code className="flex-1 truncate font-mono text-xs text-emerald-300">
                    {KEYGEN_CMD}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(KEYGEN_CMD, "keygen-cmd", "Command copied!")
                    }
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
                    aria-label="Copy ssh-keygen command"
                  >
                    {copiedId === "keygen-cmd" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Then copy the contents of{" "}
                  <code className="font-mono text-zinc-400">
                    ~/.ssh/id_ed25519.pub
                  </code>{" "}
                  into the field above.
                </p>
              </Card>
            </div>

            {/* Right Column: Key Vault */}
            <div className="space-y-3 lg:col-span-7">
              <div className="flex items-center justify-between px-0.5">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Authorized Keys
                  </h2>
                  <Badge variant="default" className="text-[11px] tabular-nums">
                    {keys.length}
                  </Badge>
                </div>
                <span className="hidden items-center gap-1.5 text-xs text-zinc-500 sm:inline-flex">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
                  Injected automatically on pod boot
                </span>
              </div>

              {loading ? (
                Array.from({ length: 2 }).map((_, i) => (
                  <Card key={i} className="p-5 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 flex-1">
                        <Skeleton className="h-10 w-10 rounded-xl bg-zinc-800/80" />
                        <div className="space-y-2 flex-1">
                          <Skeleton className="h-4 w-40 bg-zinc-800/80" />
                          <Skeleton className="h-3 w-24 bg-zinc-800/80" />
                        </div>
                      </div>
                      <Skeleton className="h-8 w-20 rounded-lg bg-zinc-800/80" />
                    </div>
                    <Skeleton className="h-9 w-full rounded-lg bg-zinc-800/80" />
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
                      <KeyRound className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-zinc-200">
                        No SSH keys in your vault
                      </p>
                      <p className="text-xs text-zinc-500">
                        Paste your public key on the left to enable instant SSH
                        access on every pod you deploy.
                      </p>
                    </div>
                  </div>
                </Card>
              ) : (
                keys.map((k) => {
                  const isConfirming = confirmDeleteId === k.$id;
                  const isDeleting = deletingId === k.$id;
                  const algo = detectKeyAlgorithm(k.public_key || "");
                  return (
                    <Card
                      key={k.$id}
                      className="group relative overflow-hidden p-4 sm:p-5 transition-colors duration-200 hover:border-emerald-500/30"
                    >
                      <div className="space-y-3.5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
                              <KeyRound className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-white truncate">
                                  {k.name}
                                </span>
                                {algo && (
                                  <Badge
                                    variant="cyan"
                                    className="text-[10px] font-mono tracking-wide"
                                  >
                                    {algo}
                                  </Badge>
                                )}
                              </div>
                              {k.$createdAt && (
                                <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                                  <Calendar className="h-3 w-3" />
                                  <span>
                                    Added{" "}
                                    {new Date(k.$createdAt).toLocaleDateString()}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {!isConfirming ? (
                              <Button
                                variant="destructive"
                                size="sm"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteId(k.$id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete
                              </Button>
                            ) : (
                              <>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  disabled={isDeleting}
                                  onClick={() => void handleDelete(k.$id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {isDeleting
                                    ? "Deleting..."
                                    : "Confirm Delete"}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Fingerprint Pill */}
                        <div className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/80 px-3 py-2">
                          <Fingerprint className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                          <code className="flex-1 truncate font-mono text-xs text-zinc-300">
                            {k.fingerprint}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopy(
                                k.fingerprint,
                                k.$id,
                                "Fingerprint copied!"
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
                          >
                            {copiedId === k.$id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </Card>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
