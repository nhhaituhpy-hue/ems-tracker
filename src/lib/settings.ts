import { getDb } from "./db";
import type {
  AppSettingsDTO,
  ParcelDefaultsDTO,
  WebhookEventType,
} from "./types";

const ALL_EVENTS: WebhookEventType[] = [
  "parcel.created",
  "parcel.shipped",
  "parcel.delivered",
  "parcel.confirmed",
  "parcel.confirmed_partial",
  "parcel.overdue",
  "parcel.cancelled",
];

function getSettingMap(): Record<string, string> {
  const db = getDb();
  const rows = db
    .prepare("SELECT key, value FROM app_settings WHERE key NOT LIKE '\\_%' ESCAPE '\\'")
    .all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

function parseWebhookEvents(raw: string | undefined): WebhookEventType[] {
  if (!raw) {
    return ["parcel.confirmed", "parcel.confirmed_partial", "parcel.overdue"];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e): e is WebhookEventType =>
      ALL_EVENTS.includes(e as WebhookEventType)
    );
  } catch {
    return ["parcel.confirmed", "parcel.confirmed_partial", "parcel.overdue"];
  }
}

export function getSettings(): AppSettingsDTO {
  const m = getSettingMap();
  const parsedDays = Number.parseInt(m.default_overdue_days || "3", 10);
  return {
    appUrl: (m.app_url || process.env.APP_URL || "").replace(/\/+$/, ""),
    webhookUrl: m.webhook_url || process.env.WEBHOOK_URL || "",
    webhookSecret: m.webhook_secret || process.env.WEBHOOK_SECRET || "",
    webhookEvents: parseWebhookEvents(m.webhook_events),
    defaultOverdueDays:
      Number.isFinite(parsedDays) && parsedDays > 0 && parsedDays <= 90
        ? parsedDays
        : 3,
    overdueBusinessDaysOnly: (m.overdue_business_days_only ?? "true") !== "false",
    defaultSenderName: m.default_sender_name || "",
    defaultSenderUnit: m.default_sender_unit || "",
    defaultSenderPhone: m.default_sender_phone || "",
    defaultSenderAddress: m.default_sender_address || "",
    defaultRecipientDept:
      m.default_recipient_dept || "Đội Hành chính Tổng hợp",
    defaultRecipientPhone: m.default_recipient_phone || "",
    defaultRecipientAddress: m.default_recipient_address || "",
  };
}

export function getPublicDefaults(): ParcelDefaultsDTO {
  const s = getSettings();
  return {
    defaultOverdueDays: s.defaultOverdueDays,
    defaultSenderName: s.defaultSenderName,
    defaultSenderUnit: s.defaultSenderUnit,
    defaultSenderPhone: s.defaultSenderPhone,
    defaultSenderAddress: s.defaultSenderAddress,
    defaultRecipientDept: s.defaultRecipientDept,
    defaultRecipientPhone: s.defaultRecipientPhone,
    defaultRecipientAddress: s.defaultRecipientAddress,
  };
}

export function updateSettings(patch: Partial<AppSettingsDTO>): AppSettingsDTO {
  const db = getDb();
  const now = new Date().toISOString();
  const upsert = db.prepare(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  );

  const pairs: Array<[string, string]> = [];
  if (patch.appUrl !== undefined) {
    pairs.push(["app_url", patch.appUrl.trim().replace(/\/+$/, "")]);
  }
  if (patch.webhookUrl !== undefined) {
    pairs.push(["webhook_url", patch.webhookUrl.trim()]);
  }
  if (patch.webhookSecret !== undefined) {
    pairs.push(["webhook_secret", patch.webhookSecret.trim()]);
  }
  if (patch.webhookEvents !== undefined) {
    const clean = patch.webhookEvents.filter((e) => ALL_EVENTS.includes(e));
    pairs.push(["webhook_events", JSON.stringify(clean)]);
  }
  if (patch.defaultOverdueDays !== undefined) {
    const val = Math.min(90, Math.max(1, Math.round(patch.defaultOverdueDays)));
    pairs.push(["default_overdue_days", String(val)]);
  }
  if (patch.overdueBusinessDaysOnly !== undefined) {
    pairs.push([
      "overdue_business_days_only",
      patch.overdueBusinessDaysOnly ? "true" : "false",
    ]);
  }
  if (patch.defaultSenderName !== undefined) {
    pairs.push(["default_sender_name", patch.defaultSenderName.trim()]);
  }
  if (patch.defaultSenderUnit !== undefined) {
    pairs.push(["default_sender_unit", patch.defaultSenderUnit.trim()]);
  }
  if (patch.defaultSenderPhone !== undefined) {
    pairs.push(["default_sender_phone", patch.defaultSenderPhone.trim()]);
  }
  if (patch.defaultSenderAddress !== undefined) {
    pairs.push(["default_sender_address", patch.defaultSenderAddress.trim()]);
  }
  if (patch.defaultRecipientDept !== undefined) {
    pairs.push(["default_recipient_dept", patch.defaultRecipientDept.trim()]);
  }
  if (patch.defaultRecipientPhone !== undefined) {
    pairs.push(["default_recipient_phone", patch.defaultRecipientPhone.trim()]);
  }
  if (patch.defaultRecipientAddress !== undefined) {
    pairs.push(["default_recipient_address", patch.defaultRecipientAddress.trim()]);
  }

  const tx = db.transaction(() => {
    for (const [k, v] of pairs) {
      upsert.run(k, v, now);
    }
  });
  tx();

  return getSettings();
}

export function resolveAppBaseUrl(requestUrl?: string): string {
  const s = getSettings();
  if (s.appUrl) return s.appUrl;
  if (requestUrl) {
    try {
      const u = new URL(requestUrl);
      return `${u.protocol}//${u.host}`;
    } catch {
      // ignore
    }
  }
  return "http://localhost:3000";
}
