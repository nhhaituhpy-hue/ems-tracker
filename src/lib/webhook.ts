import crypto from "crypto";
import { getDb } from "./db";
import { formatDateTimeVN } from "./format";
import { buildTrackingUrl, computeElapsedDays } from "./parcels";
import { getSettings, resolveAppBaseUrl } from "./settings";
import type { WebhookDeliveryDTO, WebhookEventType } from "./types";

interface ParcelWebhookRow {
  id: string;
  code: string;
  title: string;
  sender_name: string;
  sender_unit: string;
  recipient_dept: string;
  tracking_number: string;
  carrier: string;
  sent_at: string | null;
  status: string;
  overdue_days: number;
  confirmed_at: string | null;
  confirmed_by_name: string;
  confirmed_by_dept: string;
  confirm_method: string | null;
  confirm_note: string;
}

interface ItemWebhookRow {
  title: string;
  quantity: number;
  is_checked: number;
}

function buildSummaryText(
  eventType: WebhookEventType,
  parcel: ParcelWebhookRow | null,
  items: ItemWebhookRow[],
  elapsedDays: number,
  appUrl: string
): string {
  if (eventType === "webhook.test") {
    return "🔔 Kiểm tra kết nối Webhook từ hệ thống EMS Tracker thành công!";
  }
  if (!parcel) {
    return `Thông báo EMS Tracker: ${eventType}`;
  }

  const checkedCount = items.filter((i) => i.is_checked === 1).length;
  const totalCount = items.length;
  const trackingPart = parcel.tracking_number
    ? `Mã vận đơn: ${parcel.tracking_number}`
    : "Chưa có mã vận đơn";
  const detailLink = appUrl ? `\nXem chi tiết: ${appUrl}/parcels/${parcel.id}` : "";

  switch (eventType) {
    case "parcel.created":
      return `📦 Bưu kiện mới ${parcel.code}: ${parcel.title} (${totalCount} đầu mục) gửi đến ${parcel.recipient_dept}.${detailLink}`;
    case "parcel.shipped":
      return `🚚 Đã gửi bưu kiện ${parcel.code} — ${parcel.title}. ${trackingPart}.${detailLink}`;
    case "parcel.confirmed":
      return `✅ ${parcel.confirmed_by_name || "Người nhận"} (${parcel.confirmed_by_dept || parcel.recipient_dept}) đã xác nhận NHẬN ĐỦ bưu kiện ${parcel.code} — ${parcel.title} (${checkedCount}/${totalCount} mục) lúc ${formatDateTimeVN(parcel.confirmed_at)}.${detailLink}`;
    case "parcel.confirmed_partial": {
      const note = parcel.confirm_note ? `\nGhi chú: ${parcel.confirm_note}` : "";
      return `⚠️ CẢNH BÁO NHẬN THIẾU: ${parcel.confirmed_by_name || "Người nhận"} báo bưu kiện ${parcel.code} — ${parcel.title} chỉ có ${checkedCount}/${totalCount} mục lúc ${formatDateTimeVN(parcel.confirmed_at)}.${note}${detailLink}`;
    }
    case "parcel.overdue":
      return `⏰ Bưu kiện ${parcel.code} — ${parcel.title} (${trackingPart}) đã gửi ${elapsedDays} ngày (ngưỡng ${parcel.overdue_days} ngày) nhưng chưa có xác nhận từ ${parcel.recipient_dept}.${detailLink}`;
    case "parcel.cancelled":
      return `🚫 Bưu kiện ${parcel.code} — ${parcel.title} đã bị hủy.${detailLink}`;
    default:
      return `Thông báo ${eventType} cho bưu kiện ${parcel.code}.${detailLink}`;
  }
}

async function sendWebhookRequest(params: {
  targetUrl: string;
  secret: string;
  eventType: string;
  deliveryId: string;
  payloadJson: string;
  parcelId: string | null;
}): Promise<WebhookDeliveryDTO> {
  const db = getDb();
  const start = Date.now();
  const unixSeconds = String(Math.floor(start / 1000));

  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "User-Agent": "EMS-Tracker-Webhook/1.0",
    "X-Webhook-Event": params.eventType,
    "X-Webhook-Delivery": params.deliveryId,
    "X-Webhook-Timestamp": unixSeconds,
  };

  if (params.secret) {
    headers["X-Webhook-Secret"] = params.secret;
    const signature = crypto
      .createHmac("sha256", params.secret)
      .update(`${unixSeconds}.${params.payloadJson}`)
      .digest("hex");
    headers["X-Webhook-Signature"] = `sha256=${signature}`;
  }

  let status: "success" | "failed" = "failed";
  let httpStatus: number | null = null;
  let responseBody = "";
  let errorMessage = "";

  try {
    const res = await fetch(params.targetUrl, {
      method: "POST",
      headers,
      body: params.payloadJson,
      signal: AbortSignal.timeout(10_000),
    });
    httpStatus = res.status;
    responseBody = (await res.text().catch(() => "")).slice(0, 2000);
    status = res.ok ? "success" : "failed";
    if (!res.ok) {
      errorMessage = `HTTP ${res.status}`;
    }
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err);
  }

  const durationMs = Date.now() - start;
  const createdAt = new Date().toISOString();

  db.prepare(
    `INSERT INTO webhook_deliveries
       (id, parcel_id, event_type, target_url, payload_json, status, http_status, response_body, error_message, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.deliveryId,
    params.parcelId,
    params.eventType,
    params.targetUrl,
    params.payloadJson,
    status,
    httpStatus,
    responseBody,
    errorMessage,
    durationMs,
    createdAt
  );

  return {
    id: params.deliveryId,
    parcelId: params.parcelId,
    eventType: params.eventType,
    targetUrl: params.targetUrl,
    payloadJson: params.payloadJson,
    status,
    httpStatus,
    responseBody,
    errorMessage,
    durationMs,
    createdAt,
  };
}

export async function dispatchWebhook(
  eventType: WebhookEventType,
  parcelId: string | null,
  extraPayload?: {
    overrideUrl?: string;
    overrideSecret?: string;
    requestUrl?: string;
    force?: boolean;
  }
): Promise<WebhookDeliveryDTO | null> {
  const settings = getSettings();
  const targetUrl = (extraPayload?.overrideUrl ?? settings.webhookUrl).trim();
  const secret = (extraPayload?.overrideSecret ?? settings.webhookSecret).trim();

  if (!targetUrl) {
    return null;
  }

  const isTest = eventType === "webhook.test";
  if (!isTest && !extraPayload?.force && !settings.webhookEvents.includes(eventType)) {
    return null;
  }

  const db = getDb();
  let parcel: ParcelWebhookRow | null = null;
  let items: ItemWebhookRow[] = [];
  if (parcelId) {
    parcel =
      (db
        .prepare(
          `SELECT id, code, title, sender_name, sender_unit, recipient_dept, tracking_number, carrier,
                  sent_at, status, overdue_days, confirmed_at, confirmed_by_name,
                  confirmed_by_dept, confirm_method, confirm_note
           FROM parcels WHERE id = ?`
        )
        .get(parcelId) as ParcelWebhookRow | undefined) || null;
    if (parcel) {
      items = db
        .prepare(
          `SELECT title, quantity, is_checked FROM parcel_items
           WHERE parcel_id = ? ORDER BY sort_order ASC, rowid ASC`
        )
        .all(parcelId) as ItemWebhookRow[];
    }
  }

  const appUrl = resolveAppBaseUrl(extraPayload?.requestUrl);
  const deliveryId = crypto.randomUUID();
  const elapsedDays = parcel
    ? computeElapsedDays(parcel.sent_at, settings.overdueBusinessDaysOnly)
    : 0;

  const payload: Record<string, unknown> = {
    event: eventType,
    delivery_id: deliveryId,
    timestamp: new Date().toISOString(),
    summary_text: buildSummaryText(eventType, parcel, items, elapsedDays, appUrl),
  };

  if (parcel) {
    const checkedCount = items.filter((i) => i.is_checked === 1).length;
    payload.parcel = {
      id: parcel.id,
      code: parcel.code,
      title: parcel.title,
      status: parcel.status,
      sender_name: parcel.sender_name,
      sender_unit: parcel.sender_unit,
      recipient_dept: parcel.recipient_dept,
      tracking_number: parcel.tracking_number,
      carrier: parcel.carrier,
      tracking_url: buildTrackingUrl(parcel.tracking_number, parcel.carrier),
      sent_at: parcel.sent_at,
      overdue_days: parcel.overdue_days,
      elapsed_days: elapsedDays,
      item_count: items.length,
      checked_count: checkedCount,
      detail_url: appUrl ? `${appUrl}/parcels/${parcel.id}` : null,
      items: items.map((it) => ({
        title: it.title,
        quantity: it.quantity,
        is_checked: it.is_checked === 1,
      })),
    };

    if (eventType === "parcel.confirmed" || eventType === "parcel.confirmed_partial") {
      payload.confirmation = {
        method: parcel.confirm_method || "qr",
        confirmed_at: parcel.confirmed_at,
        confirmed_by_name: parcel.confirmed_by_name,
        confirmed_by_dept: parcel.confirmed_by_dept,
        note: parcel.confirm_note,
        is_complete: checkedCount === items.length,
      };
    }
  } else if (isTest) {
    payload.parcel = {
      id: "test-parcel-id",
      code: "EMS-TEST-0001",
      title: "Hồ sơ kiểm tra tích hợp Webhook",
      status: "confirmed",
      recipient_dept: settings.defaultRecipientDept,
      tracking_number: "EE000000000VN",
      item_count: 2,
      checked_count: 2,
      detail_url: appUrl ? `${appUrl}/settings` : null,
    };
  }

  return sendWebhookRequest({
    targetUrl,
    secret,
    eventType,
    deliveryId,
    payloadJson: JSON.stringify(payload),
    parcelId,
  });
}

export async function retryWebhookDelivery(
  existingId: string
): Promise<WebhookDeliveryDTO | null> {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM webhook_deliveries WHERE id = ?")
    .get(existingId) as
    | {
        id: string;
        parcel_id: string | null;
        event_type: string;
        target_url: string;
        payload_json: string;
      }
    | undefined;
  if (!row) return null;

  const settings = getSettings();
  const targetUrl = settings.webhookUrl || row.target_url;
  const deliveryId = crypto.randomUUID();

  return sendWebhookRequest({
    targetUrl,
    secret: settings.webhookSecret,
    eventType: row.event_type,
    deliveryId,
    payloadJson: row.payload_json,
    parcelId: row.parcel_id,
  });
}

export function listWebhookDeliveries(limit = 50): WebhookDeliveryDTO[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM webhook_deliveries
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(Math.min(200, Math.max(1, limit))) as Array<{
    id: string;
    parcel_id: string | null;
    event_type: string;
    target_url: string;
    payload_json: string;
    status: "success" | "failed";
    http_status: number | null;
    response_body: string;
    error_message: string;
    duration_ms: number;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    parcelId: r.parcel_id,
    eventType: r.event_type,
    targetUrl: r.target_url,
    payloadJson: r.payload_json,
    status: r.status,
    httpStatus: r.http_status,
    responseBody: r.response_body,
    errorMessage: r.error_message,
    durationMs: r.duration_ms,
    createdAt: r.created_at,
  }));
}
