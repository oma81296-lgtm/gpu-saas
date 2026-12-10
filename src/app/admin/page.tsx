"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  Bell,
  Check,
  DollarSign,
  Info,
  Layers,
  LifeBuoy,
  Lock,
  Megaphone,
  Pencil,
  Plus,
  Power,
  Send,
  Server,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type {
  CuratedTemplateDoc,
  NotificationDoc,
  OperatorSettingsDoc,
  PricingRuleDoc,
  UserProfileDoc,
} from "@/lib/appwrite/config";
import type { LiumPartnerRentalsResponse } from "@/lib/lium/types";
import type { LiveGpuModelSummary } from "@/lib/pricing";
import { formatMicroUsd, formatUsd } from "@/lib/brand";
import { useAuth } from "@/components/auth-provider";
import { AdminShell, type AdminTabKey } from "@/components/admin/admin-shell";
import { AdminPodsPanel } from "@/components/admin/admin-pods-panel";
import { AdminGpuRequestsPanel } from "@/components/admin/admin-gpu-requests-panel";
import { AdminSupportPanel } from "@/components/admin/admin-support-panel";
import { Badge, Button, Card, Input, Label, Select } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";

interface OverviewData {
  masterBalanceUsd: number | null;
  liumError: string | null;
  totalUsers: number;
  activePodsCount: number;
  liumUsdBilled: number;
  platformUsdBilled: number;
  grossMarginUsd: number;
  faultCloses: number;
  partnerRentals: LiumPartnerRentalsResponse | null;
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function extractApiError(
  data: { error?: string; details?: string[] } | null | undefined,
  fallback: string
): string {
  if (data?.details && data.details.length > 0) {
    return `${data.error || fallback}: ${data.details.join(", ")}`;
  }
  return data?.error || fallback;
}

function sortRulesForDisplay(list: PricingRuleDoc[]): PricingRuleDoc[] {
  const scopeRank = (s: PricingRuleDoc["scope"]) =>
    s === "global" ? 0 : s === "storage" ? 1 : 2;
  return [...list].sort((a, b) => {
    if (a.scope !== b.scope) return scopeRank(a.scope) - scopeRank(b.scope);
    const aEnabled = a.enabled !== false;
    const bEnabled = b.enabled !== false;
    if (aEnabled !== bEnabled) return aEnabled ? -1 : 1;
    return (a.gpu_model || "").localeCompare(b.gpu_model || "");
  });
}

export default function AdminPage() {
  const { user, loading: authLoading, authFetch } = useAuth();
  const [tab, setTab] = useState<AdminTabKey>("overview");
  const [supportUnread, setSupportUnread] = useState(0);
  const [pendingGpuRequests, setPendingGpuRequests] = useState(0);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [rules, setRules] = useState<PricingRuleDoc[]>([]);
  const [templates, setTemplates] = useState<CuratedTemplateDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [users, setUsers] = useState<UserProfileDoc[]>([]);
  const [alerts, setAlerts] = useState<OperatorSettingsDoc | null>(null);

  // New notification form
  const [notifTitle, setNotifTitle] = useState("");
  const [notifMessage, setNotifMessage] = useState("");
  const [notifSeverity, setNotifSeverity] = useState<
    "info" | "success" | "warning" | "critical"
  >("info");
  const [notifTargetUserId, setNotifTargetUserId] = useState("");
  const [notifActionLabel, setNotifActionLabel] = useState("");
  const [notifActionUrl, setNotifActionUrl] = useState("");
  const [notifDismissible, setNotifDismissible] = useState(true);
  const [notifExpiresHours, setNotifExpiresHours] = useState("");

  // New template form
  const [tplSlug, setTplSlug] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState<"base" | "ai_app" | "notebook">("ai_app");
  const [tplDesc, setTplDesc] = useState("");
  const [tplLiumId, setTplLiumId] = useState("custom:");
  const [tplImage, setTplImage] = useState("");
  const [tplPorts, setTplPorts] = useState("22,8000");
  const [tplMinVram, setTplMinVram] = useState("16");

  // New pricing rule form
  const [availableGpuModels, setAvailableGpuModels] = useState<LiveGpuModelSummary[]>([]);
  const [newScope, setNewScope] = useState<"global" | "gpu_model" | "storage">("gpu_model");
  const [newGpuModel, setNewGpuModel] = useState("");
  const [useCustomGpuModel, setUseCustomGpuModel] = useState(false);
  const [newMarkup, setNewMarkup] = useState("20");
  const [newMinRel, setNewMinRel] = useState("90");
  const [creatingRule, setCreatingRule] = useState(false);

  // Inline edit pricing rule state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editGpuModel, setEditGpuModel] = useState("");
  const [editMarkup, setEditMarkup] = useState("");
  const [editMinRel, setEditMinRel] = useState("");
  const [savingRuleEdit, setSavingRuleEdit] = useState(false);
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  const [deletingRuleId, setDeletingRuleId] = useState<string | null>(null);

  // Credit adjustment form
  const [creditUserId, setCreditUserId] = useState("");
  const [creditAmount, setCreditAmount] = useState("10");
  const [creditNote, setCreditNote] = useState("Manual goodwill credit");
  const [quotaDrafts, setQuotaDrafts] = useState<Record<string, string>>({});
  const [savingQuotaUserId, setSavingQuotaUserId] = useState<string | null>(null);
  const [globalPodCap, setGlobalPodCap] = useState("2");
  const [applyGlobalToExisting, setApplyGlobalToExisting] = useState(false);
  const [includeAdminsInGlobal, setIncludeAdminsInGlobal] = useState(false);
  const [savingGlobalQuota, setSavingGlobalQuota] = useState(false);

  // Alert form
  const [thresholdUsd, setThresholdUsd] = useState("100");
  const [discordUrl, setDiscordUrl] = useState("");
  const [tgToken, setTgToken] = useState("");
  const [tgChatId, setTgChatId] = useState("");
  const [alertEmail, setAlertEmail] = useState("");
  const [alertSupportTickets, setAlertSupportTickets] = useState(true);
  const [alertRevenueTopups, setAlertRevenueTopups] = useState(true);
  const [alertUserSignups, setAlertUserSignups] = useState(true);
  const [alertPodFaults, setAlertPodFaults] = useState(true);
  const [alertDailyDigest, setAlertDailyDigest] = useState(true);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [tgWebhookBaseUrl, setTgWebhookBaseUrl] = useState("");
  const [tgWebhookLoading, setTgWebhookLoading] = useState(false);
  const [tgWebhookInfo, setTgWebhookInfo] = useState<{
    url: string;
    pendingUpdateCount: number;
    lastErrorMessage?: string;
  } | null>(null);

  const userId = user?.userId || null;
  const isAdmin = user?.role === "admin";

  const loadAll = useCallback(async () => {
    if (!userId || !isAdmin) return;
    try {
      const [ovRes, prRes, tplRes, usRes, ntRes, alRes, qRes, gpuReqRes] = await Promise.all([
        authFetch("/api/admin/overview"),
        authFetch("/api/admin/pricing"),
        authFetch("/api/admin/templates"),
        authFetch("/api/admin/credits"),
        authFetch("/api/admin/notifications"),
        authFetch("/api/admin/alerts"),
        authFetch("/api/admin/users/quota"),
        authFetch("/api/admin/gpu-requests?status=pending"),
      ]);
      if (gpuReqRes.ok) {
        const d = (await gpuReqRes.json()) as { counts?: { pending?: number } };
        setPendingGpuRequests(d.counts?.pending || 0);
      }
      if (ovRes.ok) setOverview((await ovRes.json()) as OverviewData);
      if (prRes.ok) {
        const d = (await prRes.json()) as {
          rules?: PricingRuleDoc[];
          availableGpuModels?: LiveGpuModelSummary[];
        };
        setRules(sortRulesForDisplay(d.rules || []));
        setAvailableGpuModels(d.availableGpuModels || []);
      }
      if (tplRes.ok) {
        const d = (await tplRes.json()) as { templates?: CuratedTemplateDoc[] };
        setTemplates(d.templates || []);
      }
      if (ntRes.ok) {
        const d = (await ntRes.json()) as { notifications?: NotificationDoc[] };
        setNotifications(d.notifications || []);
      }
      if (usRes.ok) {
        const d = (await usRes.json()) as { users?: UserProfileDoc[] };
        setUsers(d.users || []);
        if (d.users && d.users.length > 0) {
          setCreditUserId((prev) => prev || d.users![0].user_id);
        }
      }
      if (qRes.ok) {
        const d = (await qRes.json()) as { defaultMaxConcurrentPods?: number };
        if (typeof d.defaultMaxConcurrentPods === "number") {
          setGlobalPodCap(String(d.defaultMaxConcurrentPods));
        }
      }
      if (alRes.ok) {
        const d = (await alRes.json()) as { settings?: OperatorSettingsDoc | null };
        if (d.settings) {
          setAlerts(d.settings);
          setThresholdUsd(String(d.settings.master_balance_alert_threshold_usd ?? 100));
          setDiscordUrl(d.settings.discord_webhook_url || "");
          setTgToken(d.settings.telegram_bot_token || "");
          setTgChatId(d.settings.telegram_chat_id || "");
          setAlertEmail(d.settings.alert_email || "");
          setAlertSupportTickets(d.settings.alert_support_tickets !== false);
          setAlertRevenueTopups(d.settings.alert_revenue_topups !== false);
          setAlertUserSignups(d.settings.alert_user_signups !== false);
          setAlertPodFaults(d.settings.alert_pod_faults !== false);
          setAlertDailyDigest(d.settings.alert_daily_digest !== false);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load admin data");
    }
  }, [userId, isAdmin, authFetch]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      void loadAll();
    }
  }, [authLoading, isAdmin, loadAll]);

  useEffect(() => {
    if (user?.role === "admin") {
      setSupportUnread(user.adminUnreadSupportCount || 0);
    }
  }, [user?.role, user?.adminUnreadSupportCount]);

  const hasGlobalRule = rules.some((r) => r.scope === "global");
  const hasStorageRule = rules.some((r) => r.scope === "storage");
  const hasEnabledGlobalRule = rules.some(
    (r) => r.scope === "global" && r.enabled !== false
  );
  const effectiveNewScope =
    (hasGlobalRule && newScope === "global") ||
    (hasStorageRule && newScope === "storage")
      ? "gpu_model"
      : newScope;

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    const trimmedModel = newGpuModel.trim();
    if (effectiveNewScope === "gpu_model" && !trimmedModel) {
      toast.error("Please select or enter a GPU model name.");
      return;
    }

    const parsedMarkup = parseFiniteNumber(newMarkup);
    if (parsedMarkup === null || parsedMarkup < 0 || parsedMarkup > 500) {
      toast.error("Markup % must be a number between 0 and 500.");
      return;
    }

    const parsedMinRel = parseFiniteNumber(newMinRel);
    if (parsedMinRel === null || parsedMinRel < 0 || parsedMinRel > 100) {
      toast.error("Min reliability score must be between 0 and 100.");
      return;
    }

    setCreatingRule(true);
    try {
      const res = await authFetch("/api/admin/pricing", {
        method: "POST",
        body: JSON.stringify({
          scope: effectiveNewScope,
          gpuModel: effectiveNewScope === "gpu_model" ? trimmedModel : null,
          markupPercent: parsedMarkup,
          minReliabilityScore: parsedMinRel,
          enabled: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        rule?: PricingRuleDoc;
        error?: string;
        details?: string[];
      };
      if (!res.ok || !data.rule) {
        throw new Error(extractApiError(data, "Failed to create pricing rule"));
      }
      setRules((prev) => sortRulesForDisplay([...prev, data.rule!]));
      if (effectiveNewScope === "gpu_model") {
        setNewGpuModel("");
      } else {
        setNewScope("gpu_model");
      }
      toast.success("Pricing rule saved!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save rule");
    } finally {
      setCreatingRule(false);
    }
  }

  function startEditRule(rule: PricingRuleDoc) {
    setEditingRuleId(rule.$id);
    setEditGpuModel(rule.gpu_model || "");
    setEditMarkup(String(rule.markup_percent ?? 20));
    setEditMinRel(String(rule.min_reliability_score ?? 90));
  }

  async function handleUpdateRule(rule: PricingRuleDoc) {
    const parsedMarkup = parseFiniteNumber(editMarkup);
    if (parsedMarkup === null || parsedMarkup < 0 || parsedMarkup > 500) {
      toast.error("Markup % must be a number between 0 and 500.");
      return;
    }
    const parsedMinRel = parseFiniteNumber(editMinRel);
    if (parsedMinRel === null || parsedMinRel < 0 || parsedMinRel > 100) {
      toast.error("Min reliability score must be between 0 and 100.");
      return;
    }
    const trimmedModel = editGpuModel.trim();
    if (rule.scope === "gpu_model" && !trimmedModel) {
      toast.error("GPU model name cannot be empty.");
      return;
    }

    setSavingRuleEdit(true);
    try {
      const payload: Record<string, unknown> = {
        id: rule.$id,
        markupPercent: parsedMarkup,
        minReliabilityScore: parsedMinRel,
      };
      if (rule.scope === "gpu_model") {
        payload.gpuModel = trimmedModel;
      }

      const res = await authFetch("/api/admin/pricing", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        rule?: PricingRuleDoc;
        error?: string;
        details?: string[];
      };
      if (!res.ok || !data.rule) {
        throw new Error(extractApiError(data, "Failed to update rule"));
      }
      setRules((prev) =>
        sortRulesForDisplay(prev.map((r) => (r.$id === rule.$id ? data.rule! : r)))
      );
      setEditingRuleId(null);
      toast.success("Pricing rule updated!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSavingRuleEdit(false);
    }
  }

  async function handleToggleRuleEnabled(rule: PricingRuleDoc) {
    const nextEnabled = rule.enabled === false;
    setTogglingRuleId(rule.$id);
    try {
      const res = await authFetch("/api/admin/pricing", {
        method: "PATCH",
        body: JSON.stringify({
          id: rule.$id,
          enabled: nextEnabled,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        rule?: PricingRuleDoc;
        error?: string;
        details?: string[];
      };
      if (!res.ok || !data.rule) {
        throw new Error(extractApiError(data, "Failed to toggle rule status"));
      }
      setRules((prev) =>
        sortRulesForDisplay(prev.map((r) => (r.$id === rule.$id ? data.rule! : r)))
      );
      toast.success(nextEnabled ? "Pricing rule enabled" : "Pricing rule disabled");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Toggle failed");
    } finally {
      setTogglingRuleId(null);
    }
  }

  async function handleDeleteRule(rule: PricingRuleDoc) {
    const label =
      rule.scope === "global"
        ? "the Global Default rule (system will fall back to +20% markup / 90% min reliability)"
        : `the pricing rule for "${rule.gpu_model || "unknown GPU"}"`;
    if (!window.confirm(`Delete ${label}?`)) {
      return;
    }

    setDeletingRuleId(rule.$id);
    try {
      const res = await authFetch(
        `/api/admin/pricing?id=${encodeURIComponent(rule.$id)}`,
        {
          method: "DELETE",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        details?: string[];
      };
      if (!res.ok) {
        throw new Error(extractApiError(data, "Failed to delete rule"));
      }
      if (editingRuleId === rule.$id) {
        setEditingRuleId(null);
      }
      setRules((prev) => prev.filter((r) => r.$id !== rule.$id));
      toast.success("Pricing rule removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeletingRuleId(null);
    }
  }

  async function handleAdjustCredits(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch("/api/admin/credits", {
        method: "POST",
        body: JSON.stringify({
          userId: creditUserId,
          amountUsd: Number(creditAmount),
          note: creditNote,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Adjustment failed");
      toast.success("User credit balance updated!");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Adjustment failed");
    }
  }

  async function handleUpdateQuota(targetUserId: string, rawValue: string) {
    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
      toast.error("Pod cap must be a whole number between 0 and 100.");
      return;
    }
    setSavingQuotaUserId(targetUserId);
    try {
      const res = await authFetch("/api/admin/users/quota", {
        method: "PATCH",
        body: JSON.stringify({
          userId: targetUserId,
          maxConcurrentPods: parsed,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to update pod cap");
      toast.success(`Concurrent pod cap updated to ${parsed}.`);
      setQuotaDrafts((prev) => {
        const next = { ...prev };
        delete next[targetUserId];
        return next;
      });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update pod cap");
    } finally {
      setSavingQuotaUserId(null);
    }
  }

  async function handleSaveGlobalQuota(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number(globalPodCap);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
      toast.error("Global pod cap must be a whole number between 0 and 100.");
      return;
    }
    setSavingGlobalQuota(true);
    try {
      const res = await authFetch("/api/admin/users/quota", {
        method: "PUT",
        body: JSON.stringify({
          defaultMaxConcurrentPods: parsed,
          applyToExistingUsers: applyGlobalToExisting,
          includeAdmins: applyGlobalToExisting && includeAdminsInGlobal,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        updatedUsersCount?: number;
      };
      if (!res.ok) throw new Error(data.error || "Failed to save global pod cap");
      toast.success(
        applyGlobalToExisting
          ? `Global default set to ${parsed} and applied to ${data.updatedUsersCount ?? 0} user(s).`
          : `Global default pod cap for new users set to ${parsed}.`
      );
      setApplyGlobalToExisting(false);
      setIncludeAdminsInGlobal(false);
      setQuotaDrafts({});
      await loadAll();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save global pod cap"
      );
    } finally {
      setSavingGlobalQuota(false);
    }
  }

  async function handleSaveAlerts(e: React.FormEvent) {
    e.preventDefault();
    const res = await authFetch("/api/admin/alerts", {
      method: "PUT",
      body: JSON.stringify({
        masterBalanceAlertThresholdUsd: Number(thresholdUsd),
        discordWebhookUrl: discordUrl || null,
        telegramBotToken: tgToken || null,
        telegramChatId: tgChatId || null,
        alertEmail: alertEmail || null,
        alertSupportTickets,
        alertRevenueTopups,
        alertUserSignups,
        alertPodFaults,
        alertDailyDigest,
      }),
    });
    if (res.ok) {
      toast.success("Alert settings saved!");
      await loadAll();
    } else {
      toast.error("Failed to save alert settings");
    }
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch("/api/admin/templates", {
        method: "POST",
        body: JSON.stringify({
          slug: tplSlug,
          name: tplName,
          category: tplCategory,
          description: tplDesc,
          liumTemplateId: tplLiumId,
          dockerImage: tplImage || undefined,
          defaultPorts: tplPorts || "22",
          minVramGb: Number(tplMinVram) || 0,
          sortOrder: templates.length + 1,
          enabled: true,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to add template");
      toast.success(`Template "${tplName}" added!`);
      setTplSlug("");
      setTplName("");
      setTplDesc("");
      setTplLiumId("custom:");
      setTplImage("");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add template");
    }
  }

  async function handleDeleteTemplate(id: string) {
    const res = await authFetch(`/api/admin/templates?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      toast.success("Template deleted");
      setTemplates((prev) => prev.filter((t) => t.$id !== id));
    }
  }

  async function handleSendNotification(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch("/api/admin/notifications", {
        method: "POST",
        body: JSON.stringify({
          title: notifTitle,
          message: notifMessage,
          severity: notifSeverity,
          targetUserId: notifTargetUserId || null,
          actionLabel: notifActionLabel || null,
          actionUrl: notifActionUrl || null,
          dismissible: notifDismissible,
          expiresInHours: notifExpiresHours ? Number(notifExpiresHours) : null,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to send notification");
      toast.success("Notification published!");
      setNotifTitle("");
      setNotifMessage("");
      setNotifActionLabel("");
      setNotifActionUrl("");
      setNotifExpiresHours("");
      window.dispatchEvent(new Event("voltgpu:notifications-updated"));
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to publish");
    }
  }

  async function handleToggleNotification(notif: NotificationDoc) {
    const res = await authFetch("/api/admin/notifications", {
      method: "PATCH",
      body: JSON.stringify({ id: notif.$id, active: !notif.active }),
    });
    if (res.ok) {
      setNotifications((prev) =>
        prev.map((n) => (n.$id === notif.$id ? { ...n, active: !n.active } : n))
      );
      window.dispatchEvent(new Event("voltgpu:notifications-updated"));
      toast.success(notif.active ? "Notification paused" : "Notification activated");
    }
  }

  async function handleDeleteNotification(id: string) {
    const res = await authFetch(
      `/api/admin/notifications?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setNotifications((prev) => prev.filter((n) => n.$id !== id));
      window.dispatchEvent(new Event("voltgpu:notifications-updated"));
      toast.success("Notification deleted");
    }
  }

  async function handleTestAlert() {
    const res = await authFetch("/api/admin/alerts", { method: "POST" });
    if (res.ok) toast.success("Test alert dispatched!");
    else toast.error("Failed to dispatch test alert");
  }

  async function handleSendDailyDigest() {
    setSendingDigest(true);
    try {
      const res = await authFetch("/api/admin/alerts", {
        method: "POST",
        body: JSON.stringify({ action: "daily_digest" }),
      });
      if (res.ok) toast.success("Daily Ops Digest sent to Telegram/Discord!");
      else toast.error("Failed to dispatch Daily Ops Digest");
    } finally {
      setSendingDigest(false);
    }
  }

  async function handleRegisterTelegramWebhook() {
    setTgWebhookLoading(true);
    try {
      const res = await authFetch("/api/admin/alerts", {
        method: "POST",
        body: JSON.stringify({
          action: "register_telegram_webhook",
          webhookBaseUrl:
            tgWebhookBaseUrl.trim() ||
            (typeof window !== "undefined" ? window.location.origin : ""),
        }),
      });
      const data = (await res.json()) as {
        webhookUrl?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to activate Two-Way Bot");
      }
      toast.success(`Telegram Two-Way Bot active at ${data.webhookUrl}`);
      setTgWebhookInfo({
        url: data.webhookUrl || "",
        pendingUpdateCount: 0,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Webhook setup failed");
    } finally {
      setTgWebhookLoading(false);
    }
  }

  async function handleCheckTelegramWebhook() {
    setTgWebhookLoading(true);
    try {
      const res = await authFetch("/api/admin/alerts", {
        method: "POST",
        body: JSON.stringify({ action: "telegram_webhook_status" }),
      });
      const data = (await res.json()) as {
        info?: {
          url: string;
          pendingUpdateCount: number;
          lastErrorMessage?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.info) {
        throw new Error(data.error || "Failed to fetch webhook status");
      }
      setTgWebhookInfo(data.info);
      toast.success(
        data.info.url ? "Two-Way Bot webhook is active" : "No webhook registered yet"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Status check failed");
    } finally {
      setTgWebhookLoading(false);
    }
  }

  async function handleDeleteTelegramWebhook() {
    setTgWebhookLoading(true);
    try {
      const res = await authFetch("/api/admin/alerts", {
        method: "POST",
        body: JSON.stringify({ action: "delete_telegram_webhook" }),
      });
      if (!res.ok) throw new Error("Failed to disconnect webhook");
      setTgWebhookInfo({ url: "", pendingUpdateCount: 0 });
      toast.success("Telegram Two-Way Bot webhook disconnected");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Disconnect failed");
    } finally {
      setTgWebhookLoading(false);
    }
  }

  return (
    <AdminShell
      activeTab={tab}
      onTabChange={setTab}
      supportUnread={supportUnread}
      pendingGpuRequests={pendingGpuRequests}
    >
      {!authLoading && (!user || user.role !== "admin") ? (
        <Card className="p-12 text-center space-y-3 max-w-lg mx-auto my-8">
          <ShieldCheck className="h-8 w-8 text-violet-400 mx-auto" />
          <h1 className="text-lg font-semibold text-white">Admin Access Required</h1>
          <p className="text-xs text-zinc-400">
            {!user ? (
              "Sign in with an administrator account to access the Operations Suite."
            ) : (
              <>
                Add your email to <code>ADMIN_EMAILS</code> in <code>.env.local</code> or set{" "}
                <code>role: &quot;admin&quot;</code> on your profile in Appwrite.
              </>
            )}
          </p>
          {!user && (
            <div className="pt-2">
              <Link href="/login?next=%2Fadmin">
                <Button size="sm">Sign in to Admin Portal</Button>
              </Link>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">
                Operations Suite
              </h1>
              <p className="text-sm text-zinc-400 mt-1">
                Wholesale Lium reconciliation, markup rules, user credits, and automated alerts.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["overview", "Overview", Activity],
                  ["pods", "Pods & Logs", Server],
                  ["gpu_requests", "GPU Requests", Lock],
                  ["support", "Support", LifeBuoy],
                  ["pricing", "Pricing Rules", Sliders],
                  ["templates", "Templates", Layers],
                  ["users", "User Credits", Users],
                  ["notifications", "Notifications", Megaphone],
                  ["alerts", "Alerts", Bell],
                ] as const
              ).map(([key, label, Icon]) => (
                <Button
                  key={key}
                  size="sm"
                  variant={tab === key ? "default" : "secondary"}
                  onClick={() => setTab(key)}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                  {key === "support" && supportUnread > 0 && (
                    <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-500 px-1 text-[10px] font-bold text-zinc-950 dark:text-white">
                      {supportUnread}
                    </span>
                  )}
                  {key === "gpu_requests" && pendingGpuRequests > 0 && (
                    <span className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-zinc-950">
                      {pendingGpuRequests}
                    </span>
                  )}
                </Button>
              ))}
            </div>
          </div>

          {tab === "pods" && <AdminPodsPanel />}

          {tab === "gpu_requests" && (
            <AdminGpuRequestsPanel
              onPendingCountChange={setPendingGpuRequests}
            />
          )}

          {tab === "overview" && !overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Card key={i} className="p-5 space-y-2">
                    <Skeleton className="h-3 w-28 bg-zinc-800/80" />
                    <Skeleton className="h-7 w-24 bg-zinc-800/80" />
                  </Card>
                ))}
              </div>
              <Card className="p-5 space-y-3">
                <Skeleton className="h-4 w-56 bg-zinc-800/80" />
                {Array.from({ length: 3 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-full bg-zinc-800/80" />
                ))}
              </Card>
            </div>
          )}

          {tab === "overview" && overview && (
            <div className="space-y-6">
              {overview.liumError && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                  Lium API status: {overview.liumError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="p-5">
                  <div className="text-xs text-zinc-400">Master Lium Balance</div>
                  <div className="text-2xl font-mono font-bold text-emerald-400 mt-1">
                    {overview.masterBalanceUsd !== null
                      ? formatUsd(overview.masterBalanceUsd)
                      : "—"}
                  </div>
                </Card>
                <Card className="p-5">
                  <div className="text-xs text-zinc-400">30d Retail Billed</div>
                  <div className="text-2xl font-mono font-bold text-white mt-1">
                    {formatUsd(overview.platformUsdBilled)}
                  </div>
                </Card>
                <Card className="p-5">
                  <div className="text-xs text-zinc-400">30d Wholesale (Lium)</div>
                  <div className="text-2xl font-mono font-bold text-zinc-300 mt-1">
                    {formatUsd(overview.liumUsdBilled)}
                  </div>
                </Card>
                <Card className="p-5">
                  <div className="text-xs text-zinc-400">30d Gross Margin / Faults</div>
                  <div className="text-2xl font-mono font-bold text-cyan-400 mt-1">
                    {formatUsd(overview.grossMarginUsd)}{" "}
                    <span className="text-xs text-red-400 font-normal">
                      ({overview.faultCloses} faults)
                    </span>
                  </div>
                </Card>
              </div>

              <Card className="overflow-x-auto">
                <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    Lium Partner Rentals by Customer (<code>/partners/me/rentals</code>)
                  </h2>
                  <Badge>
                    {overview.activePodsCount} active pods • {overview.totalUsers} users
                  </Badge>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5">customer_ref</th>
                      <th className="px-4 py-2.5 text-right">Rentals</th>
                      <th className="px-4 py-2.5 text-right">GPU Hours</th>
                      <th className="px-4 py-2.5 text-right">Wholesale USD</th>
                      <th className="px-4 py-2.5 text-right">Fault Closes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {!overview.partnerRentals ||
                    overview.partnerRentals.rows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-zinc-500">
                          No partner rental rows in this 30-day window.
                        </td>
                      </tr>
                    ) : (
                      overview.partnerRentals.rows.map((r) => (
                        <tr key={r.bucket}>
                          <td className="px-4 py-2.5 font-mono text-zinc-200">
                            {r.bucket}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono">{r.rentals}</td>
                          <td className="px-4 py-2.5 text-right font-mono">
                            {r.gpu_hours.toFixed(2)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-emerald-400">
                            {formatUsd(r.usd_billed)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono">
                            {r.fault_closes > 0 ? (
                              <Badge variant="red">{r.fault_closes}</Badge>
                            ) : (
                              "0"
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </Card>
            </div>
          )}

          {tab === "pricing" && (() => {
            const gpuModelStatsMap = new Map(
              availableGpuModels.map((m) => [m.gpuModel.trim().toLowerCase(), m])
            );
            const existingGpuKeys = new Set(
              rules
                .filter((r) => r.scope === "gpu_model" && r.gpu_model)
                .map((r) => r.gpu_model!.trim().toLowerCase())
            );
            const keyCounts = new Map<string, number>();
            for (const r of rules) {
              const key =
                r.scope === "global"
                  ? "__global__"
                  : r.scope === "storage"
                    ? "__storage__"
                    : `gpu:${(r.gpu_model || "").trim().toLowerCase()}`;
              keyCounts.set(key, (keyCounts.get(key) || 0) + 1);
            }
            const activeRulesCount = rules.filter((r) => r.enabled !== false).length;

            return (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-3 text-xs text-zinc-400">
                  <Info className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <p>
                    <span className="text-zinc-200 font-medium">Global Default</span> applies to all GPU models without a specific override, and is used as the fallback for{" "}
                    <span className="text-zinc-200 font-medium">Persistent Volumes &amp; Backups</span> unless a dedicated{" "}
                    <span className="text-zinc-200 font-medium">Storage &amp; Volumes</span> rule is enabled.
                    Rule changes apply immediately to marketplace pricing and new pod deployments; already-running pods keep their launch rate.
                  </p>
                </div>

                {!hasEnabledGlobalRule && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <p>
                      No enabled Global Default rule is active. The platform is currently using the hardcoded system fallback (
                      <span className="font-mono font-semibold">+20% markup</span>,{" "}
                      <span className="font-mono font-semibold">90% min reliability</span>
                      ).
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <Card className="p-5">
                    <h2 className="text-sm font-semibold text-white mb-4">
                      Add Markup Rule
                    </h2>
                    <form onSubmit={handleCreateRule} className="space-y-3">
                      <div className="space-y-1">
                        <Label>Scope</Label>
                        <Select
                          value={effectiveNewScope}
                          onChange={(e) =>
                            setNewScope(
                              e.target.value as "global" | "gpu_model" | "storage"
                            )
                          }
                        >
                          <option value="gpu_model">Per GPU Model</option>
                          <option value="storage" disabled={hasStorageRule}>
                            {hasStorageRule
                              ? "Storage & Volumes (already exists)"
                              : "Storage & Volumes"}
                          </option>
                          <option value="global" disabled={hasGlobalRule}>
                            {hasGlobalRule
                              ? "Global Default (already exists)"
                              : "Global Default"}
                          </option>
                        </Select>
                        {hasGlobalRule && (
                          <p className="text-[11px] text-zinc-500">
                            Edit the existing Global Default rule on the right to change default rates.
                          </p>
                        )}
                      </div>

                      {effectiveNewScope === "gpu_model" && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <Label>GPU Model (exact match)</Label>
                            {availableGpuModels.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setUseCustomGpuModel((prev) => !prev);
                                  setNewGpuModel("");
                                }}
                                className="text-[11px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                              >
                                {useCustomGpuModel
                                  ? "Choose from live models"
                                  : "Enter custom model"}
                              </button>
                            )}
                          </div>

                          {availableGpuModels.length > 0 && !useCustomGpuModel ? (
                            <Select
                              value={newGpuModel}
                              onChange={(e) => setNewGpuModel(e.target.value)}
                            >
                              <option value="">Select a live GPU model…</option>
                              {availableGpuModels.map((m) => {
                                const alreadyHasRule = existingGpuKeys.has(
                                  m.gpuModel.trim().toLowerCase()
                                );
                                return (
                                  <option
                                    key={m.gpuModel}
                                    value={m.gpuModel}
                                    disabled={alreadyHasRule}
                                  >
                                    {m.gpuModel} ({m.nodeCount}{" "}
                                    {m.nodeCount === 1 ? "node" : "nodes"} · from{" "}
                                    {formatUsd(m.minWholesalePerGpuHr)}/hr)
                                    {alreadyHasRule ? " — rule exists" : ""}
                                  </option>
                                );
                              })}
                            </Select>
                          ) : (
                            <Input
                              required
                              value={newGpuModel}
                              onChange={(e) => setNewGpuModel(e.target.value)}
                              placeholder="e.g. H100 80GB HBM3"
                              list="live-gpu-models-list"
                            />
                          )}
                          <datalist id="live-gpu-models-list">
                            {availableGpuModels.map((m) => (
                              <option key={m.gpuModel} value={m.gpuModel} />
                            ))}
                          </datalist>
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label>Markup % (0–500)</Label>
                        <Input
                          type="number"
                          required
                          min={0}
                          max={500}
                          step="0.5"
                          value={newMarkup}
                          onChange={(e) => setNewMarkup(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Min Reliability Score (0–100)</Label>
                        <Input
                          type="number"
                          required
                          min={0}
                          max={100}
                          step="1"
                          value={newMinRel}
                          onChange={(e) => setNewMinRel(e.target.value)}
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        className="w-full"
                        disabled={creatingRule}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {creatingRule ? "Saving…" : "Save Rule"}
                      </Button>
                    </form>
                  </Card>

                  <Card className="lg:col-span-2 p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-white">
                        Pricing Rules
                      </h2>
                      <Badge variant="default">
                        {activeRulesCount} active / {rules.length} total
                      </Badge>
                    </div>

                    {rules.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-zinc-800 px-4 py-8 text-center text-xs text-zinc-500">
                        No pricing rules configured yet. Add a Global Default or per-GPU rule to override the +20% / 90% fallback.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {rules.map((r) => {
                          const isEditing = editingRuleId === r.$id;
                          const isEnabled = r.enabled !== false;
                          const minRel = r.min_reliability_score ?? 90;
                          const ruleKey =
                            r.scope === "global"
                              ? "__global__"
                              : r.scope === "storage"
                                ? "__storage__"
                                : `gpu:${(r.gpu_model || "").trim().toLowerCase()}`;
                          const isDuplicate = (keyCounts.get(ruleKey) || 0) > 1;
                          const liveMatch =
                            r.scope === "gpu_model" && r.gpu_model
                              ? gpuModelStatsMap.get(r.gpu_model.trim().toLowerCase())
                              : null;

                          return (
                            <div
                              key={r.$id}
                              className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
                                isEnabled
                                  ? "border-zinc-800 bg-zinc-950/60"
                                  : "border-zinc-800/60 bg-zinc-950/30 opacity-75"
                              }`}
                            >
                              {isEditing ? (
                                <div className="flex flex-wrap items-center gap-3 flex-1">
                                  {r.scope === "global" ? (
                                    <span className="font-semibold text-white min-w-[110px]">
                                      Global Default
                                    </span>
                                  ) : r.scope === "storage" ? (
                                    <span className="font-semibold text-white min-w-[110px]">
                                      Storage &amp; Volumes
                                    </span>
                                  ) : (
                                    <div className="flex items-center gap-1.5">
                                      <Label className="text-[11px] text-zinc-400">
                                        GPU
                                      </Label>
                                      <Input
                                        required
                                        value={editGpuModel}
                                        onChange={(e) => setEditGpuModel(e.target.value)}
                                        list="live-gpu-models-list"
                                        placeholder="e.g. H100 80GB HBM3"
                                        className="h-8 w-44 text-xs"
                                      />
                                    </div>
                                  )}
                                  <div className="flex items-center gap-1.5">
                                    <Label className="text-[11px] text-zinc-400">
                                      Markup %
                                    </Label>
                                    <Input
                                      type="number"
                                      required
                                      min={0}
                                      max={500}
                                      step="0.5"
                                      value={editMarkup}
                                      onChange={(e) => setEditMarkup(e.target.value)}
                                      className="h-8 w-20 font-mono text-xs"
                                    />
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <Label className="text-[11px] text-zinc-400">
                                      Min Rel %
                                    </Label>
                                    <Input
                                      type="number"
                                      required
                                      min={0}
                                      max={100}
                                      step="1"
                                      value={editMinRel}
                                      onChange={(e) => setEditMinRel(e.target.value)}
                                      className="h-8 w-20 font-mono text-xs"
                                    />
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`font-semibold ${
                                      isEnabled ? "text-white" : "text-zinc-400 line-through"
                                    }`}
                                  >
                                    {r.scope === "global"
                                      ? "Global Default"
                                      : r.scope === "storage"
                                        ? "Storage & Volumes"
                                        : `GPU: ${r.gpu_model || "(missing model)"}`}
                                  </span>
                                  <Badge variant={isEnabled ? "emerald" : "default"}>
                                    {isEnabled ? "Active" : "Disabled"}
                                  </Badge>
                                  {isDuplicate && (
                                    <Badge variant="red">Duplicate</Badge>
                                  )}
                                  {r.scope === "gpu_model" &&
                                    availableGpuModels.length > 0 && (
                                      <Badge variant={liveMatch ? "cyan" : "amber"}>
                                        {liveMatch
                                          ? `${liveMatch.nodeCount} live ${
                                              liveMatch.nodeCount === 1 ? "node" : "nodes"
                                            }`
                                          : "0 live nodes"}
                                      </Badge>
                                    )}
                                  <span className="font-mono text-emerald-400">
                                    +{r.markup_percent}% markup
                                  </span>
                                  <span className="text-zinc-400">
                                    Min reliability: {minRel}%
                                  </span>
                                </div>
                              )}

                              <div className="flex items-center gap-1.5">
                                {isEditing ? (
                                  <>
                                    <Button
                                      size="sm"
                                      disabled={savingRuleEdit}
                                      onClick={() => void handleUpdateRule(r)}
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      Save
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={savingRuleEdit}
                                      onClick={() => setEditingRuleId(null)}
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={togglingRuleId === r.$id}
                                      onClick={() => void handleToggleRuleEnabled(r)}
                                      title={isEnabled ? "Disable rule" : "Enable rule"}
                                    >
                                      <Power
                                        className={`h-3.5 w-3.5 ${
                                          isEnabled ? "text-emerald-400" : "text-zinc-500"
                                        }`}
                                      />
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => startEditRule(r)}
                                      title="Edit rule"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                      variant="destructive"
                                      size="sm"
                                      disabled={deletingRuleId === r.$id}
                                      onClick={() => void handleDeleteRule(r)}
                                      title="Delete rule"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>
                </div>
              </div>
            );
          })()}

          {tab === "templates" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="p-5">
                <h2 className="text-sm font-semibold text-white mb-4">
                  Add Curated Template
                </h2>
                <form onSubmit={handleCreateTemplate} className="space-y-3">
                  <div className="space-y-1">
                    <Label>Name</Label>
                    <Input
                      required
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="SGLang Inference Server"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label>Slug</Label>
                      <Input
                        required
                        value={tplSlug}
                        onChange={(e) => setTplSlug(e.target.value)}
                        placeholder="sglang"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Category</Label>
                      <Select
                        value={tplCategory}
                        onChange={(e) =>
                          setTplCategory(e.target.value as "base" | "ai_app" | "notebook")
                        }
                      >
                        <option value="ai_app">1-Click AI App</option>
                        <option value="base">Base OS/CUDA</option>
                        <option value="notebook">Notebook</option>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Lium Template UUID or custom:image:tag</Label>
                    <Input
                      required
                      value={tplLiumId}
                      onChange={(e) => setTplLiumId(e.target.value)}
                      placeholder="custom:lmsysorg/sglang:latest"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Docker Image (display)</Label>
                    <Input
                      value={tplImage}
                      onChange={(e) => setTplImage(e.target.value)}
                      placeholder="lmsysorg/sglang:latest"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label>Default Ports</Label>
                      <Input
                        value={tplPorts}
                        onChange={(e) => setTplPorts(e.target.value)}
                        placeholder="22,8000"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Min VRAM (GB)</Label>
                      <Input
                        type="number"
                        value={tplMinVram}
                        onChange={(e) => setTplMinVram(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Description</Label>
                    <Input
                      required
                      value={tplDesc}
                      onChange={(e) => setTplDesc(e.target.value)}
                      placeholder="Fast LLM serving runtime with RadixAttention."
                    />
                  </div>
                  <Button type="submit" size="sm" className="w-full">
                    <Plus className="h-3.5 w-3.5" />
                    Add Template
                  </Button>
                </form>
              </Card>

              <Card className="lg:col-span-2 p-5 space-y-3">
                <h2 className="text-sm font-semibold text-white">
                  Curated Templates ({templates.length})
                </h2>
                <div className="space-y-2">
                  {templates.map((t) => (
                    <div
                      key={t.$id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{t.name}</span>
                          <Badge variant={t.category === "ai_app" ? "cyan" : "default"}>
                            {t.category}
                          </Badge>
                          <span className="text-zinc-500 font-mono">
                            ≥{t.min_vram_gb}GB VRAM
                          </span>
                        </div>
                        <p className="text-zinc-400">{t.description}</p>
                        <div className="font-mono text-[11px] text-zinc-500 truncate">
                          {t.lium_template_id}
                        </div>
                      </div>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => void handleDeleteTemplate(t.$id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {tab === "users" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="space-y-6">
                <Card className="p-5">
                  <h2 className="text-sm font-semibold text-white mb-1 flex items-center gap-2">
                    <Sliders className="h-4 w-4 text-emerald-400" />
                    Global Pod Quota
                  </h2>
                  <p className="text-[11px] text-zinc-400 mb-4">
                    Default concurrent pod cap for new signups. Individual users
                    can still be overridden in the table.
                  </p>
                  <form onSubmit={handleSaveGlobalQuota} className="space-y-3">
                    <div className="space-y-1">
                      <Label>Default Concurrent Pod Cap (0–100)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        required
                        value={globalPodCap}
                        onChange={(e) => setGlobalPodCap(e.target.value)}
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyGlobalToExisting}
                        onChange={(e) => {
                          setApplyGlobalToExisting(e.target.checked);
                          if (!e.target.checked) setIncludeAdminsInGlobal(false);
                        }}
                        className="mt-0.5 accent-emerald-500"
                      />
                      <span>
                        Also apply to all existing standard users
                      </span>
                    </label>
                    {applyGlobalToExisting && (
                      <label className="flex items-start gap-2 pl-5 text-xs text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeAdminsInGlobal}
                          onChange={(e) =>
                            setIncludeAdminsInGlobal(e.target.checked)
                          }
                          className="mt-0.5 accent-emerald-500"
                        />
                        <span>Include admin accounts too</span>
                      </label>
                    )}
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingGlobalQuota}
                      className="w-full"
                    >
                      {savingGlobalQuota
                        ? "Saving..."
                        : applyGlobalToExisting
                          ? "Save & Apply Globally"
                          : "Save Global Default"}
                    </Button>
                  </form>
                </Card>

                <Card className="p-5">
                  <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-emerald-400" />
                    Manual Credit Adjustment
                  </h2>
                  <form onSubmit={handleAdjustCredits} className="space-y-3">
                    <div className="space-y-1">
                      <Label>User</Label>
                      <Select
                        value={creditUserId}
                        onChange={(e) => setCreditUserId(e.target.value)}
                      >
                        {users.map((u) => (
                          <option key={u.$id} value={u.user_id}>
                            {u.email || u.user_id} ({formatMicroUsd(u.balance_micro_usd)})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Amount USD (positive to grant, negative to deduct)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={creditAmount}
                        onChange={(e) => setCreditAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Audit Note</Label>
                      <Input
                        required
                        value={creditNote}
                        onChange={(e) => setCreditNote(e.target.value)}
                      />
                    </div>
                    <Button type="submit" size="sm" className="w-full">
                      Apply Adjustment
                    </Button>
                  </form>
                </Card>
              </div>

              <Card className="lg:col-span-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3 text-right">Pod Cap</th>
                      <th className="px-4 py-3 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {users.map((u) => (
                      <tr key={u.$id}>
                        <td className="px-4 py-3">
                          <div className="font-medium text-white">
                            {u.email || u.name || u.user_id}
                          </div>
                          <div className="font-mono text-[11px] text-zinc-500">
                            {u.user_id}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={u.role === "admin" ? "violet" : "default"}>
                            {u.role}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-mono">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              aria-label={`Concurrent pod cap for ${u.email || u.user_id}`}
                              value={
                                quotaDrafts[u.user_id] ??
                                String(u.max_concurrent_pods ?? 2)
                              }
                              onChange={(e) =>
                                setQuotaDrafts((prev) => ({
                                  ...prev,
                                  [u.user_id]: e.target.value,
                                }))
                              }
                              className="w-16 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-right text-xs font-mono text-white focus:border-emerald-500/60 focus:outline-none"
                            />
                            {quotaDrafts[u.user_id] !== undefined &&
                              quotaDrafts[u.user_id] !==
                                String(u.max_concurrent_pods ?? 2) && (
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={savingQuotaUserId === u.user_id}
                                  onClick={() =>
                                    void handleUpdateQuota(
                                      u.user_id,
                                      quotaDrafts[u.user_id]
                                    )
                                  }
                                  className="h-7 px-2 text-[11px]"
                                >
                                  {savingQuotaUserId === u.user_id ? "..." : "Save"}
                                </Button>
                              )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-emerald-400">
                          {formatMicroUsd(u.balance_micro_usd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </div>
          )}

          {tab === "notifications" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="p-5">
                <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-emerald-400" />
                  Send Client Notification
                </h2>
                <form onSubmit={handleSendNotification} className="space-y-3">
                  <div className="space-y-1">
                    <Label>Title</Label>
                    <Input
                      required
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      placeholder="New H200 Nodes Online"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Message</Label>
                    <Input
                      required
                      value={notifMessage}
                      onChange={(e) => setNotifMessage(e.target.value)}
                      placeholder="Dedicated 8x H200 SXM5 nodes are now available in Tokyo & US-East."
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label>Severity</Label>
                      <Select
                        value={notifSeverity}
                        onChange={(e) =>
                          setNotifSeverity(
                            e.target.value as "info" | "success" | "warning" | "critical"
                          )
                        }
                      >
                        <option value="info">Info (Cyan)</option>
                        <option value="success">Success (Emerald)</option>
                        <option value="warning">Warning (Amber)</option>
                        <option value="critical">Critical (Red)</option>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Expires in (hrs, opt.)</Label>
                      <Input
                        type="number"
                        min={1}
                        max={720}
                        value={notifExpiresHours}
                        onChange={(e) => setNotifExpiresHours(e.target.value)}
                        placeholder="24"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Audience</Label>
                    <Select
                      value={notifTargetUserId}
                      onChange={(e) => setNotifTargetUserId(e.target.value)}
                    >
                      <option value="">All Users (Broadcast)</option>
                      {users.map((u) => (
                        <option key={u.$id} value={u.user_id}>
                          Only: {u.email || u.user_id}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label>CTA Label (opt.)</Label>
                      <Input
                        value={notifActionLabel}
                        onChange={(e) => setNotifActionLabel(e.target.value)}
                        placeholder="Browse GPUs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>CTA URL (opt.)</Label>
                      <Input
                        value={notifActionUrl}
                        onChange={(e) => setNotifActionUrl(e.target.value)}
                        placeholder="/browse"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={notifDismissible}
                      onChange={(e) => setNotifDismissible(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    Allow users to dismiss banner
                  </label>
                  <Button type="submit" size="sm" className="w-full">
                    <Send className="h-3.5 w-3.5" />
                    Publish Notification
                  </Button>
                </form>
              </Card>

              <Card className="lg:col-span-2 p-5 space-y-3">
                <h2 className="text-sm font-semibold text-white">
                  Published Notifications ({notifications.length})
                </h2>
                {notifications.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-8 text-center">
                    No notifications published yet. Send one on the left and it will
                    appear in the notification bar under the header immediately.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {notifications.map((n) => (
                      <div
                        key={n.$id}
                        className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 text-xs"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-white">{n.title}</span>
                            <Badge
                              variant={
                                n.severity === "critical"
                                  ? "red"
                                  : n.severity === "warning"
                                    ? "amber"
                                    : n.severity === "success"
                                      ? "emerald"
                                      : "cyan"
                              }
                            >
                              {n.severity}
                            </Badge>
                            <Badge variant={n.active ? "emerald" : "default"}>
                              {n.active ? "Active" : "Paused"}
                            </Badge>
                            <Badge>
                              {n.target_user_id ? `User: ${n.target_user_id}` : "Broadcast"}
                            </Badge>
                          </div>
                          <p className="text-zinc-400">{n.message}</p>
                          <div className="text-[11px] text-zinc-500">
                            Created {new Date(n.$createdAt).toLocaleString()}
                            {n.expires_at
                              ? ` • Expires ${new Date(n.expires_at).toLocaleString()}`
                              : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleToggleNotification(n)}
                          >
                            {n.active ? "Pause" : "Activate"}
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => void handleDeleteNotification(n.$id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {tab === "support" && (
            <AdminSupportPanel onUnreadChange={setSupportUnread} />
          )}

          {tab === "alerts" && (
            <Card className="w-full p-6">
              <form onSubmit={handleSaveAlerts} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    Automated Operator Alerts
                  </h2>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={sendingDigest}
                      onClick={() => void handleSendDailyDigest()}
                    >
                      <Activity className="h-3.5 w-3.5" />
                      {sendingDigest ? "Sending Digest..." : "Send Daily Digest"}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleTestAlert()}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send Test Alert
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Master Lium Balance Alert Threshold (USD)</Label>
                  <Input
                    type="number"
                    value={thresholdUsd}
                    onChange={(e) => setThresholdUsd(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Discord Webhook URL</Label>
                  <Input
                    value={discordUrl}
                    onChange={(e) => setDiscordUrl(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Telegram Bot Token</Label>
                    <Input
                      value={tgToken}
                      onChange={(e) => setTgToken(e.target.value)}
                      placeholder="123456:ABC-DEF..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Telegram Chat ID</Label>
                    <Input
                      value={tgChatId}
                      onChange={(e) => setTgChatId(e.target.value)}
                      placeholder="-1001234567890"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Alert Email (logged / Appwrite Messaging target)</Label>
                  <Input
                    type="email"
                    value={alertEmail}
                    onChange={(e) => setAlertEmail(e.target.value)}
                    placeholder="ops@voltgpu.cloud"
                  />
                </div>

                {/* Automated Event Toggles */}
                <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
                  <Label className="block">Business &amp; Ops Event Triggers</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      {
                        label: "💰 Revenue / Credit Top-Ups",
                        desc: "Instant ping on payment success",
                        checked: alertRevenueTopups,
                        onChange: setAlertRevenueTopups,
                      },
                      {
                        label: "👤 New User Signups",
                        desc: "Notify when a new account is created",
                        checked: alertUserSignups,
                        onChange: setAlertUserSignups,
                      },
                      {
                        label: "🚨 Pod Provisioning & Faults",
                        desc: "Alert on failed launches or provider faults",
                        checked: alertPodFaults,
                        onChange: setAlertPodFaults,
                      },
                      {
                        label: "🎫 Support Tickets & Replies",
                        desc: "Notify on new tickets and user messages",
                        checked: alertSupportTickets,
                        onChange: setAlertSupportTickets,
                      },
                      {
                        label: "📊 Daily 24h Ops Digest",
                        desc: "Scheduled summary via /api/internal/daily-digest",
                        checked: alertDailyDigest,
                        onChange: setAlertDailyDigest,
                      },
                    ].map((item) => (
                      <label
                        key={item.label}
                        className="flex items-start gap-2.5 rounded-lg border border-zinc-800/90 bg-zinc-950/60 p-3 cursor-pointer hover:border-zinc-700 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={item.checked}
                          onChange={(e) => item.onChange(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-zinc-700 accent-emerald-500 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {item.desc}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <Button type="submit" size="sm">
                  Save Alert Settings
                </Button>
                {alerts && (
                  <p className="text-[11px] text-zinc-500">
                    Used by <code>meter-pods</code>, <code>reconcile-and-alert</code>, payment webhooks, support tickets, and daily cron <code>POST /api/internal/daily-digest</code>.
                  </p>
                )}
              </form>
            </Card>
          )}

          {tab === "alerts" && (
            <Card className="w-full p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Two-Way Telegram Ops Bot
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Reply directly to support ticket alerts or run <code>/stats</code>, <code>/balance</code>, and <code>/tickets</code> from Telegram.
                  </p>
                </div>
                {tgWebhookInfo && (
                  <Badge variant={tgWebhookInfo.url ? "emerald" : "default"}>
                    {tgWebhookInfo.url ? "Webhook Active" : "Not Connected"}
                  </Badge>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>Public HTTPS App URL (required by Telegram)</Label>
                <Input
                  value={tgWebhookBaseUrl}
                  onChange={(e) => setTgWebhookBaseUrl(e.target.value)}
                  placeholder="https://yourdomain.com (or https://xxxx.ngrok-free.app for local testing)"
                />
                <p className="text-[11px] text-zinc-500">
                  Registers <code>/api/webhooks/telegram</code> with a signed secret token and restricts commands strictly to your saved Telegram Chat ID.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={tgWebhookLoading || !tgToken || !tgChatId}
                  onClick={() => void handleRegisterTelegramWebhook()}
                >
                  {tgWebhookLoading ? "Working..." : "Activate Two-Way Bot"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={tgWebhookLoading || !tgToken}
                  onClick={() => void handleCheckTelegramWebhook()}
                >
                  Check Status
                </Button>
                {tgWebhookInfo?.url && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={tgWebhookLoading}
                    onClick={() => void handleDeleteTelegramWebhook()}
                  >
                    Disconnect
                  </Button>
                )}
              </div>

              {tgWebhookInfo && (
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-xs space-y-1">
                  <div className="text-zinc-300">
                    <span className="text-zinc-500">Webhook URL:</span>{" "}
                    <code className="text-emerald-400">
                      {tgWebhookInfo.url || "None"}
                    </code>
                  </div>
                  <div className="text-zinc-400">
                    Pending updates: {tgWebhookInfo.pendingUpdateCount}
                  </div>
                  {tgWebhookInfo.lastErrorMessage && (
                    <div className="text-amber-300">
                      Last Telegram error: {tgWebhookInfo.lastErrorMessage}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3.5 text-xs text-zinc-400 space-y-1.5">
                <div className="font-medium text-zinc-200">
                  Available Telegram Commands
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <div>
                    <code>/stats</code> — 24h revenue, signups, pods &amp; tickets
                  </div>
                  <div>
                    <code>/balance</code> — Master Lium balance check
                  </div>
                  <div>
                    <code>/tickets</code> — List open support tickets
                  </div>
                  <div>
                    <code>/reply &lt;id&gt; &lt;msg&gt;</code> — Reply to a ticket
                  </div>
                  <div>
                    <code>/resolve &lt;id&gt;</code> / <code>/close &lt;id&gt;</code> — Lock ticket
                  </div>
                  <div>
                    <strong>Swipe-reply</strong> to any 🎫 alert — Instant live reply
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}
    </AdminShell>
  );
}
