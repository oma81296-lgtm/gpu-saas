import type {
  SupportAttachmentMeta,
  SupportCategory,
  SupportPriority,
  SupportStatus,
} from "./appwrite/config";

export const SUPPORT_CATEGORIES: {
  value: SupportCategory;
  label: string;
  description: string;
}[] = [
  {
    value: "pod_issue",
    label: "Pod / GPU Issue",
    description: "Boot failures, crashes, CUDA errors, or performance drops",
  },
  {
    value: "ssh_access",
    label: "SSH / Connectivity",
    description: "SSH key problems, port forwarding, or Jupyter access",
  },
  {
    value: "billing",
    label: "Billing & Credits",
    description: "Top-ups, invoices, credit balance, or refund requests",
  },
  {
    value: "account",
    label: "Account & Security",
    description: "Login, MFA, API keys, or account settings",
  },
  {
    value: "quota_increase",
    label: "Quota Increase",
    description: "Request a higher concurrent pod limit for your account",
  },
  {
    value: "feature_request",
    label: "Feature Request",
    description: "New GPU models, templates, or console improvements",
  },
  {
    value: "other",
    label: "Other",
    description: "General questions and anything else",
  },
];

export const SUPPORT_PRIORITIES: {
  value: SupportPriority;
  label: string;
  badgeVariant: "default" | "cyan" | "amber" | "red";
}[] = [
  { value: "low", label: "Low", badgeVariant: "default" },
  { value: "normal", label: "Normal", badgeVariant: "cyan" },
  { value: "high", label: "High", badgeVariant: "amber" },
  { value: "urgent", label: "Urgent", badgeVariant: "red" },
];

export const SUPPORT_STATUSES: {
  value: SupportStatus;
  label: string;
  badgeVariant: "default" | "emerald" | "amber" | "cyan" | "violet";
}[] = [
  { value: "open", label: "Open", badgeVariant: "cyan" },
  { value: "waiting_on_staff", label: "Waiting on Staff", badgeVariant: "amber" },
  { value: "waiting_on_user", label: "Staff Replied", badgeVariant: "emerald" },
  { value: "resolved", label: "Resolved", badgeVariant: "violet" },
  { value: "closed", label: "Closed", badgeVariant: "default" },
];

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;

export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "pdf",
  "txt",
  "log",
  "json",
  "csv",
  "md",
]);

export const ATTACHMENT_ACCEPT_ATTR =
  "image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,application/json,.log,.txt,.md,.csv,.json";

export function getCategoryLabel(category: SupportCategory): string {
  return (
    SUPPORT_CATEGORIES.find((c) => c.value === category)?.label || category
  );
}

export function getPriorityMeta(priority: SupportPriority) {
  return (
    SUPPORT_PRIORITIES.find((p) => p.value === priority) ||
    SUPPORT_PRIORITIES[1]
  );
}

export function getStatusMeta(status: SupportStatus) {
  return (
    SUPPORT_STATUSES.find((s) => s.value === status) || SUPPORT_STATUSES[0]
  );
}

export function isImageMimeType(mimeType: string): boolean {
  return /^image\/(png|jpeg|jpg|webp|gif)$/i.test(mimeType);
}

export function parseAttachments(
  raw?: string | null
): SupportAttachmentMeta[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SupportAttachmentMeta =>
        Boolean(item) &&
        typeof item.fileId === "string" &&
        typeof item.name === "string" &&
        typeof item.mimeType === "string" &&
        typeof item.sizeBytes === "number"
    );
  } catch {
    return [];
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return "";
  return filename.slice(idx + 1).toLowerCase().trim();
}
