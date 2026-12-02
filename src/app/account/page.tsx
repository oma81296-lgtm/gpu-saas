"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  User,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { GitHubIcon, GoogleIcon } from "@/components/auth/oauth-buttons";
import { TwoFactorSecurityCard } from "@/components/auth/two-factor-card";
import { getBrowserAccount } from "@/lib/appwrite/client";
import {
  getOAuthErrorMessage,
  isOAuthProviderId,
  startOAuthFlow,
  type OAuthProviderId,
} from "@/lib/appwrite/oauth";
import { Badge, Button, Card, Input, Label } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

type AccountTab = "profile" | "signin" | "security";

function parseAccountTab(value: string | null): AccountTab | null {
  if (value === "profile" || value === "signin" || value === "security") {
    return value;
  }
  return null;
}

export default function AccountSecurityPage() {
  const { user, loading, mfaRequired, refreshProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<AccountTab>("profile");

  const [connecting, setConnecting] = useState<OAuthProviderId | null>(null);
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(
    null
  );
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [sendingRecovery, setSendingRecovery] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);

  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [updatingPassword, setUpdatingPassword] = useState(false);

  const [editingName, setEditingName] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [savingName, setSavingName] = useState(false);

  // Sync initial tab from URL (?tab=...) and surface OAuth link failures redirected back to /account
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const requestedTab = parseAccountTab(url.searchParams.get("tab"));
      const errorCode = url.searchParams.get("error");
      const provider = url.searchParams.get("provider");

      if (errorCode) {
        setActiveTab("signin");
        const msg = getOAuthErrorMessage(errorCode, provider);
        if (msg) toast.error(msg);
        url.searchParams.delete("error");
        url.searchParams.delete("provider");
        url.searchParams.set("tab", "signin");
        window.history.replaceState(
          {},
          document.title,
          url.pathname + url.search
        );
      } else if (requestedTab) {
        setActiveTab(requestedTab);
      }
    } catch {
      // Non-fatal
    }
  }, []);

  function handleSelectTab(tab: AccountTab) {
    setActiveTab(tab);
    try {
      const url = new URL(window.location.href);
      if (tab === "profile") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tab);
      }
      window.history.replaceState(
        {},
        document.title,
        url.pathname + url.search
      );
    } catch {
      // Non-fatal
    }
  }

  const auth = user?.auth;
  const identities = auth?.identities || [];
  const supportedIdentities = identities.filter((i) =>
    isOAuthProviderId(i.provider)
  );
  const hasPassword = Boolean(auth?.hasPassword);
  const githubIdentity = supportedIdentities.find(
    (i) => i.provider === "github"
  );
  const googleIdentity = supportedIdentities.find(
    (i) => i.provider === "google"
  );

  // Prevent user from removing their last remaining supported sign-in method
  const totalAuthMethods = (hasPassword ? 1 : 0) + supportedIdentities.length;
  const canDisconnectIdentity = totalAuthMethods > 1;

  function resetPasswordForm() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }

  function handleToggleChangePassword() {
    setShowChangePassword((prev) => {
      if (prev) resetPasswordForm();
      return !prev;
    });
  }

  async function handleCopyAccountId(userId: string) {
    try {
      await navigator.clipboard.writeText(userId);
      toast.success("Account ID copied!");
    } catch {
      toast.error("Could not copy Account ID to clipboard.");
    }
  }

  function handleStartEditName() {
    setDisplayNameInput(user?.name || "");
    setEditingName(true);
  }

  async function handleSaveDisplayName(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = displayNameInput.trim();
    if (!trimmed) {
      toast.error("Display name cannot be empty.");
      return;
    }
    if (trimmed === (user?.name || "").trim()) {
      setEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      const account = getBrowserAccount();
      await account.updateName(trimmed);
      await refreshProfile();
      setEditingName(false);
      toast.success("Display name updated.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not update display name."
      );
    } finally {
      setSavingName(false);
    }
  }

  function handleConnectProvider(provider: OAuthProviderId) {
    setConnecting(provider);
    try {
      startOAuthFlow(provider, {
        next: "/account?tab=signin",
        source: "account",
        expectedUserId: user?.userId,
      });
    } catch (err) {
      setConnecting(null);
      toast.error(
        err instanceof Error
          ? err.message
          : `Could not connect ${provider === "github" ? "GitHub" : "Google"}`
      );
    }
  }

  async function handleDisconnectIdentity(identityId: string, label: string) {
    if (!canDisconnectIdentity) {
      toast.error(
        "Set a password or connect another provider before disconnecting your only sign-in method."
      );
      return;
    }
    setDisconnectingId(identityId);
    try {
      const account = getBrowserAccount();
      await account.deleteIdentity(identityId);
      setConfirmDisconnectId(null);
      await refreshProfile();
      toast.success(`${label} disconnected from your account.`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : `Could not disconnect ${label}.`
      );
    } finally {
      setDisconnectingId(null);
    }
  }

  async function handleSendVerificationEmail() {
    if (!user?.email) return;
    setSendingVerification(true);
    try {
      const account = getBrowserAccount();
      await account.createVerification(
        `${window.location.origin}/verify-email`
      );
      toast.success(
        `Verification link sent to ${user.email}. Check your inbox!`
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Could not send verification email."
      );
    } finally {
      setSendingVerification(false);
    }
  }

  async function handleSendSetPasswordEmail() {
    if (!user?.email) return;
    setSendingRecovery(true);
    try {
      const account = getBrowserAccount();
      await account.createRecovery(
        user.email,
        `${window.location.origin}/reset-password`
      );
      toast.success(
        `Password setup link sent to ${user.email}. Check your inbox!`
      );
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Could not send password setup email."
      );
    } finally {
      setSendingRecovery(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters.");
      return;
    }
    if (newPassword === currentPassword) {
      toast.error("New password must be different from your current password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match.");
      return;
    }

    setUpdatingPassword(true);
    try {
      const account = getBrowserAccount();
      await account.updatePassword(newPassword, currentPassword);
      resetPasswordForm();
      setShowChangePassword(false);
      await refreshProfile();
      toast.success("Password updated successfully.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not update password."
      );
    } finally {
      setUpdatingPassword(false);
    }
  }

  const oauthProviders = [
    {
      id: "github" as const,
      label: "GitHub",
      identity: githubIdentity,
      disconnectedDescription: "Connect GitHub for one-click developer sign-in.",
      fallbackLinkedLabel: "Linked GitHub account",
      icon: <GitHubIcon className="h-4 w-4" />,
      buttonIcon: <GitHubIcon className="h-3.5 w-3.5" />,
      iconContainerClass: "text-white",
    },
    {
      id: "google" as const,
      label: "Google",
      identity: googleIdentity,
      disconnectedDescription: "Connect Google for fast workspace sign-in.",
      fallbackLinkedLabel: "Linked Google account",
      icon: <GoogleIcon className="h-4 w-4" />,
      buttonIcon: <GoogleIcon className="h-3.5 w-3.5" />,
      iconContainerClass: "",
    },
  ];

  return (
    <AppShell>
      <div className="w-full space-y-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Account
          </h1>
          <p className="text-sm text-zinc-400">
            Manage your profile identity, password, and linked OAuth providers.
          </p>
        </div>

        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-36 w-full rounded-xl bg-zinc-900" />
            <Skeleton className="h-64 w-full rounded-xl bg-zinc-900" />
          </div>
        ) : mfaRequired ? (
          <Card className="p-6 text-center space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <p className="text-sm text-zinc-300">
              Complete two-factor verification to view and manage your account
              security settings.
            </p>
            <Link href="/mfa-challenge?next=/account">
              <Button size="sm">Verify 2FA</Button>
            </Link>
          </Card>
        ) : !user ? (
          <Card className="p-6 text-center space-y-3">
            <p className="text-sm text-zinc-300">
              Sign in to view and manage your connected accounts.
            </p>
            <Link href="/login?next=/account">
              <Button size="sm">Sign in</Button>
            </Link>
          </Card>
        ) : (
          <div className="space-y-5">
            {/* Section Tabs */}
            <div
              role="tablist"
              aria-label="Account and security sections"
              className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-1"
            >
              {(
                [
                  {
                    id: "profile" as const,
                    label: "Profile",
                    Icon: User,
                    dot: !auth?.emailVerified
                      ? "bg-amber-400"
                      : null,
                    dotTitle: "Email not verified",
                  },
                  {
                    id: "signin" as const,
                    label: "Sign-In Methods",
                    Icon: Link2,
                    dot: null,
                    dotTitle: undefined,
                  },
                  {
                    id: "security" as const,
                    label: "Two-Factor Auth",
                    Icon: ShieldCheck,
                    dot: auth?.mfaEnabled ? "bg-emerald-400" : null,
                    dotTitle: "2FA enabled",
                  },
                ] as const
              ).map(({ id, label, Icon, dot, dotTitle }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`account-tab-${id}`}
                    aria-selected={isActive}
                    aria-controls={`account-panel-${id}`}
                    onClick={() => handleSelectTab(id)}
                    className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      isActive
                        ? "bg-zinc-800 text-white shadow-sm"
                        : "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-200"
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? "text-emerald-400" : "text-zinc-500"
                      }`}
                    />
                    <span className="truncate">{label}</span>
                    {dot && (
                      <span
                        title={dotTitle}
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Profile Summary Tab */}
            {activeTab === "profile" && (
              <div
                role="tabpanel"
                id="account-panel-profile"
                aria-labelledby="account-tab-profile"
                className="w-full max-w-2xl"
              >
                <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Account Identity
                  </h2>
                </div>
                <Badge
                  variant={user.role === "admin" ? "violet" : "emerald"}
                  className="capitalize"
                >
                  {user.role}
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-zinc-500">Display Name</p>
                    {!editingName && (
                      <button
                        type="button"
                        onClick={handleStartEditName}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                  {editingName ? (
                    <form
                      onSubmit={handleSaveDisplayName}
                      className="flex items-center gap-1.5 pt-0.5"
                    >
                      <Input
                        type="text"
                        aria-label="Display Name"
                        autoFocus
                        required
                        maxLength={128}
                        disabled={savingName}
                        value={displayNameInput}
                        onChange={(e) => setDisplayNameInput(e.target.value)}
                        placeholder="Your name"
                        className="h-7 text-xs px-2"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={savingName}
                        className="h-7 px-2.5 text-xs"
                      >
                        {savingName ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          "Save"
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={savingName}
                        onClick={() => setEditingName(false)}
                        className="h-7 px-2 text-xs"
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <p className="font-medium text-white truncate">
                      {user.name || "Not set"}
                    </p>
                  )}
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-zinc-500">Email Address</p>
                    {auth?.emailVerified ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" />
                        Verified
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={sendingVerification}
                        onClick={handleSendVerificationEmail}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-400 hover:text-amber-300 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {sendingVerification ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Mail className="h-3 w-3" />
                        )}
                        <span>
                          {sendingVerification ? "Sending..." : "Verify email"}
                        </span>
                      </button>
                    )}
                  </div>
                  <p className="font-medium text-white truncate">{user.email}</p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs">
                <span className="text-zinc-400">
                  Account ID:{" "}
                  <span className="font-mono text-zinc-200">{user.userId}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyAccountId(user.userId)}
                  className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
                </Card>
              </div>
            )}

            {/* Connected Sign-In Methods Tab */}
            {activeTab === "signin" && (
              <div
                role="tabpanel"
                id="account-panel-signin"
                aria-labelledby="account-tab-signin"
                className="w-fit max-w-full"
              >
                <Card className="p-5 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Connected Sign-In Methods
                  </h2>
                </div>
                <p className="text-xs text-zinc-400">
                  Connect providers that use the same verified email (
                  <span className="text-zinc-300">{user.email}</span>) to sign
                  into this exact account without losing credits or pods.
                </p>
              </div>

              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-zinc-950/50">
                {/* Email & Password Row */}
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-emerald-400">
                        <KeyRound className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-white">
                            Email &amp; Password
                          </p>
                          <Badge variant={hasPassword ? "emerald" : "default"}>
                            {hasPassword ? "Enabled" : "Not set"}
                          </Badge>
                        </div>
                        <p className="text-xs text-zinc-400">
                          {hasPassword
                            ? `Sign in with ${user.email} and your password.`
                            : "You signed up with OAuth. Set a password anytime via email."}
                        </p>
                      </div>
                    </div>

                    {hasPassword ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleToggleChangePassword}
                      >
                        {showChangePassword ? "Cancel" : "Change password"}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={sendingRecovery}
                        onClick={handleSendSetPasswordEmail}
                      >
                        {sendingRecovery ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Mail className="h-3.5 w-3.5" />
                        )}
                        <span>Set password via email</span>
                      </Button>
                    )}
                  </div>

                  {showChangePassword && hasPassword && (
                    <form
                      onSubmit={handleChangePassword}
                      className="mt-3 grid grid-cols-1 gap-3 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3.5 sm:grid-cols-3"
                    >
                      <div className="space-y-1">
                        <Label htmlFor="current-pw">Current password</Label>
                        <Input
                          id="current-pw"
                          type="password"
                          autoComplete="current-password"
                          required
                          disabled={updatingPassword}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="••••••••"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="next-pw">New password</Label>
                        <Input
                          id="next-pw"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={8}
                          disabled={updatingPassword}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min 8 chars"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="confirm-pw">Confirm new</Label>
                        <Input
                          id="confirm-pw"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={8}
                          disabled={updatingPassword}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Repeat password"
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-center justify-between pt-1">
                        <Link
                          href={`/forgot-password?email=${encodeURIComponent(user.email)}`}
                          className="text-xs text-emerald-400 hover:underline"
                        >
                          Forgot current password?
                        </Link>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={updatingPassword}
                        >
                          {updatingPassword ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Saving...
                            </>
                          ) : (
                            "Update password"
                          )}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>

                {/* OAuth Provider Rows */}
                {oauthProviders.map((provider) => {
                  const identity = provider.identity;
                  const isConfirming =
                    identity !== undefined &&
                    confirmDisconnectId === identity.id;
                  const isDisconnecting =
                    identity !== undefined && disconnectingId === identity.id;

                  return (
                    <div key={provider.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 ${provider.iconContainerClass}`}
                          >
                            {provider.icon}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium text-white">
                                {provider.label}
                              </p>
                              <Badge
                                variant={identity ? "emerald" : "default"}
                              >
                                {identity ? "Connected" : "Not connected"}
                              </Badge>
                            </div>
                            <p className="text-xs text-zinc-400">
                              {identity
                                ? identity.providerEmail ||
                                  provider.fallbackLinkedLabel
                                : provider.disconnectedDescription}
                            </p>
                          </div>
                        </div>

                        {identity ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!canDisconnectIdentity || isDisconnecting}
                            title={
                              canDisconnectIdentity
                                ? `Disconnect ${provider.label}`
                                : "Add another sign-in method before disconnecting"
                            }
                            onClick={() =>
                              setConfirmDisconnectId((prev) =>
                                prev === identity.id ? null : identity.id
                              )
                            }
                          >
                            {isDisconnecting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Unlink className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {isConfirming ? "Cancel" : "Disconnect"}
                            </span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={connecting !== null}
                            onClick={() => handleConnectProvider(provider.id)}
                          >
                            {connecting === provider.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              provider.buttonIcon
                            )}
                            <span>Connect {provider.label}</span>
                          </Button>
                        )}
                      </div>

                      {isConfirming && identity && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs">
                          <p className="text-zinc-200">
                            Disconnect{" "}
                            <span className="font-semibold text-white">
                              {provider.label}
                            </span>
                            ? You won&apos;t be able to sign in with it until
                            you reconnect.
                          </p>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={isDisconnecting}
                              onClick={() =>
                                void handleDisconnectIdentity(
                                  identity.id,
                                  provider.label
                                )
                              }
                            >
                              {isDisconnecting ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  Disconnecting...
                                </>
                              ) : (
                                "Confirm disconnect"
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isDisconnecting}
                              onClick={() => setConfirmDisconnectId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
                </Card>
              </div>
            )}

            {/* Two-Factor Authentication Tab */}
            {activeTab === "security" && (
              <div
                role="tabpanel"
                id="account-panel-security"
                aria-labelledby="account-tab-security"
                className="w-fit max-w-full"
              >
                <TwoFactorSecurityCard />
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
