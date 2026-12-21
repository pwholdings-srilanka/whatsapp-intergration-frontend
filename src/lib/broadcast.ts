import type { BadgeTone } from "@/components/ui/StatusBadge";
import type { SyncStatus, WaState } from "./types";

/**
 * The Broadcast page: one message (with files) to Zoho customers and vendors, or to numbers from
 * an Excel file. Same shapes as backend/src/routes/broadcast.ts and services/broadcast*.ts.
 */

export const BROADCAST_FIELDS = [
  { key: "name", label: "Name" },
  { key: "company_name", label: "Your company name" },
] as const;

export const MAX_BROADCAST_BODY = 4096;
/** Numbers checked on WhatsApp per request (the page asks in rounds). */
export const CHECK_ROUND = 100;
/** Excel and CSV files up to 3 MB. */
export const MAX_IMPORT_BYTES = 3 * 1024 * 1024;

export type ContactType = "customer" | "vendor";
export type ContactTypeFilter = ContactType | "all";
export type WaFilter = "any" | "yes" | "no" | "unknown";
export type ContactFilter = { type: ContactTypeFilter; q?: string; wa: WaFilter };

export interface BroadcastOptions {
  whatsapp: WaState;
  dailyLimit: number;
  sentToday: number;
  remainingToday: number;
  batchSize: number;
  breakMinutes: number;
  minGapSeconds: number;
  maxGapSeconds: number;
  startHour: number;
  endHour: number;
  timeZone: string;
  maxRecipients: number;
  placeholders: string[];
}

export interface ContactsStatus {
  enabled: boolean;
  syncedAt: string | null;
  sync: SyncStatus;
  counts: { customers: number; vendors: number; withNumber: number };
}

export interface ContactView {
  id: string;
  type: ContactType;
  name: string;
  companyName: string | null;
  phone: string | null;
  phoneStatus: "ok" | "missing" | "invalid";
  /** null = not checked yet. */
  onWhatsApp: boolean | null;
  optedOut: boolean;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ImportedNumber {
  phone: string;
  name: string | null;
}

export interface ImportResult {
  rows: number;
  numbers: ImportedNumber[];
  invalid: string[];
  invalidCount: number;
  duplicates: number;
  truncated: boolean;
  phoneColumns: string[];
  nameColumn: string | null;
}

export type BroadcastStatus = "sending" | "paused" | "done" | "cancelled";
export type WaitReason = "gap" | "batch_break" | "daily_limit" | "quiet_hours" | "invoices" | "wa_offline";

export interface BroadcastCounts {
  total: number;
  pending: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  skipped: number;
}

export interface Broadcast {
  id: string;
  source: "zoho" | "excel";
  name: string;
  body: string;
  status: BroadcastStatus;
  waitReason: WaitReason | null;
  nextAt: string | null;
  pauseReason: string | null;
  files: number;
  createdAt: string;
  finishedAt: string | null;
  counts: BroadcastCounts;
}

export type RecipientStatus = "pending" | "sending" | "sent" | "delivered" | "read" | "failed" | "skipped";

export interface Recipient {
  phone: string;
  name: string | null;
  status: RecipientStatus;
  skipReason: string | null;
  error: string | null;
  sentAt: string | null;
}

export interface CreateResult {
  broadcastId: string;
  recipients: number;
  optedOut: number;
  invalid: string[];
  invalidCount: number;
  duplicates: number;
  noNumber: number;
  broadcast: Broadcast;
}

/** Who the broadcast goes to, as chosen on the page. */
export type Audience =
  | { source: "zoho"; count: number; contactIds: string[]; all?: undefined }
  | { source: "zoho"; count: number; all: ContactFilter; contactIds?: undefined }
  | { source: "excel"; count: number; recipients: ImportedNumber[] };

export const STATUS_UI: Record<BroadcastStatus, { label: string; tone: BadgeTone }> = {
  sending: { label: "Sending", tone: "info" },
  paused: { label: "Paused", tone: "warn" },
  done: { label: "Finished", tone: "ok" },
  cancelled: { label: "Cancelled", tone: "draft" },
};

export const WAIT_UI: Record<WaitReason, string> = {
  gap: "Waiting a little between messages",
  batch_break: "Taking a break after a batch",
  daily_limit: "Daily limit reached: continues tomorrow",
  quiet_hours: "Outside sending hours: continues in the morning",
  invoices: "Invoices are being sent first",
  wa_offline: "WhatsApp is offline: waiting for the phone",
};

export const RECIPIENT_UI: Record<RecipientStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "draft" },
  sending: { label: "Sending", tone: "info" },
  sent: { label: "Sent", tone: "info" },
  delivered: { label: "Delivered", tone: "ok" },
  read: { label: "Read", tone: "ok" },
  failed: { label: "Failed", tone: "bad" },
  skipped: { label: "Skipped", tone: "draft" },
};

export const SKIP_UI: Record<string, string> = {
  opted_out: "Replied STOP before",
  not_on_whatsapp: "Not on WhatsApp",
  cancelled: "Broadcast cancelled",
};

/** {name} and {company_name} filled in, for the preview. */
export const fillBroadcast = (body: string, values: { name: string; company_name: string }) =>
  body.replace(/\{([a-zA-Z_]+)\}/g, (m, k: string) => (k in values ? values[k as keyof typeof values] : m));

/** Fields the message uses that a broadcast doesn't have. */
export function unknownBroadcastFields(body: string): string[] {
  const keys: readonly string[] = BROADCAST_FIELDS.map((f) => f.key);
  return [...new Set([...body.matchAll(/\{([a-zA-Z_]+)\}/g)].map((m) => m[1]!).filter((k) => !keys.includes(k)))];
}

/** About how long sending takes with the pacing rules (hours, rounded up), ignoring other sends. */
export function estimateHours(n: number, o: BroadcastOptions): number {
  if (n <= 0) return 0;
  const gap = (o.minGapSeconds + o.maxGapSeconds) / 2;
  const breaks = Math.max(0, Math.ceil(n / o.batchSize) - 1);
  return Math.ceil((n * gap + breaks * o.breakMinutes * 60) / 3600);
}
