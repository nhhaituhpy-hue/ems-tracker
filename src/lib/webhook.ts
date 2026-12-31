import crypto from "crypto";
import { getDb } from "./db";
import { formatDateTimeVN, formatDateVN, formatCurrencyVND, formatSenderDisplay } from "./format";
import { buildTrackingUrl, computeElapsedDays, logParcelEvent } from "./parcels";
import { getSettings, resolveAppBaseUrl } from "./settings";
import type { WebhookDeliveryDTO, WebhookEventType } from "./types";

interface ParcelWebhookRow {
  id: string;
  code: string;
  title: string;
  status_token: string;
  tracking_only: number;
  sender_name: string;
  sender_unit: string;
  recipient_dept: string;
  tracking_number: string;
  carrier: string;
  shipping_fee: number | null;
  tracking_events_json: string;
  tracking_milestone: string;
  tracking_version: number;
  overdue_notified_at: string | null;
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

function deliveryTime(parcel: ParcelWebhookRow): string | null {
  try {
    const events: { milestone: string; datetime: string }[] = JSON.parse(
      parcel.tracking_events_json
    );
    return (
      events.find(
        (e) => e.milestone?.toLowerCase() === "delivered" && Number.isFinite(Date.parse(e.datetime))
      )?.datetime ?? null
    );
  } catch {
    return null;
  }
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
  const senderDisplay = formatSenderDisplay(parcel.sender_name, parcel.sender_unit);
  const senderLine = senderDisplay ? `\nGửi từ: ${senderDisplay}` : "";
  const trackingPart = parcel.tracking_number
    ? `Mã vận đơn: ${parcel.tracking_number}`
    : "Chưa có mã vận đơn";
  const detailLink = appUrl
    ? `\nXem chi tiết: ${appUrl}${parcel.status_token ? `/s/${parcel.status_token}` : `/parcels/${parcel.id}`}`
    : "";

  switch (eventType) {
    case "parcel.created":
      return `📦 Bưu kiện mới ${parcel.code}: ${parcel.title} (${totalCount} đầu mục) gửi đến ${parcel.recipient_dept}.${detailLink}`;
    case "parcel.shipped":
      return `🚚 Đã gửi bưu kiện ${parcel.code} — ${parcel.title}. ${trackingPart}.${detailLink}`;
    case "parcel.delivered": {
      const deliveredAt = deliveryTime(parcel);
      const when = deliveredAt
        ? ` lúc ${formatDateTimeVN(deliveredAt).replaceAll("/", "-").replace(" ", " ngày ")}`
        : "";
      if (parcel.tracking_only) {
        return `📦 Hãng vận chuyển báo đã giao thành công vận đơn ${parcel.tracking_number}${when}.${detailLink}`;
      }
      const fee = parcel.shipping_fee == null ? "" : ` (${formatCurrencyVND(parcel.shipping_fee)})`;
      const sent = parcel.sent_at
        ? ` gửi ngày ${formatDateVN(parcel.sent_at).replaceAll("/", "-")}`
        : "";
      const wait =
        parcel.status === "in_transit"
          ? "\n⏳ Chờ đơn vị nhận kiểm đếm và xác nhận hồ sơ qua mã QR."
          : "";
      return `📦 ${parcel.carrier || "Bưu điện"} báo đã giao thành công vận đơn ${parcel.tracking_number}${fee}${when}.\n${senderDisplay || "Người gửi"}${sent} đến ${parcel.recipient_dept}.${wait}${detailLink}`;
    }
    case "parcel.confirmed":
      return `✅ NHẬN ĐỦ: ${parcel.confirmed_by_name || "Người nhận"} (${parcel.confirmed_by_dept || parcel.recipient_dept}) đã xác nhận nhận đủ bưu kiện ${parcel.code} — ${parcel.title} (${checkedCount}/${totalCount} mục) lúc ${formatDateTimeVN(parcel.confirmed_at)}.${senderLine}${detailLink}`;
    case "parcel.confirmed_partial": {
      const missingItems = items.filter((i) => i.is_checked !== 1);
      const missingTitles = missingItems
        .map((i) => (i.quantity > 1 ? `${i.title} (SL: ${i.quantity})` : i.title))
        .join(", ");
      const missingLine = missingTitles ? `\nMục còn thiếu: ${missingTitles}` : "";
      const noteLine = parcel.confirm_note ? `\nGhi chú: ${parcel.confirm_note}` : "";
      return `⚠️ BÁO NHẬN THIẾU (Cần bổ sung ngay): ${parcel.confirmed_by_name || "Người nhận"} (${parcel.confirmed_by_dept || parcel.recipient_dept}) báo bưu kiện ${parcel.code} — ${parcel.title} chỉ có ${checkedCount}/${totalCount} mục lúc ${formatDateTimeVN(parcel.confirmed_at)}.${senderLine}${missingLine}${noteLine}${detailLink}`;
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
  const attemptId = crypto.randomUUID();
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
    // A default n8n response is not proof that the Zalo node succeeded.
    let acknowledged = res.ok;
    if (new URL(params.targetUrl).pathname.endsWith("/webhook/ems-tracker")) {
      try {
        acknowledged = res.ok && JSON.parse(responseBody).ok === true;
      } catch {
        acknowledged = false;
      }
    }
    status = acknowledged ? "success" : "failed";
    if (!acknowledged) errorMessage = "Thiếu xác nhận gửi từ n8n";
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
    attemptId,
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
    id: attemptId,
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

interface Job {
  id: string;
  parcel_id: string;
  event_type: WebhookEventType;
  tracking_version: number;
}

// An event has a stable delivery ID across HTTP attempts, including after a restart.
export function enqueueNotification(event: WebhookEventType, parcelId: string): string | null {
  const settings = getSettings();
  if (!settings.webhookUrl || !settings.webhookEvents.includes(event)) return null;
  const db = getDb();
  const id = crypto.randomUUID();
  const result = db
    .prepare(
      `INSERT INTO notification_jobs
      (id,parcel_id,event_type,shipment_key,tracking_version)
    SELECT ?,id,?,CASE WHEN ? = 'parcel.delivered' THEN UPPER(TRIM(tracking_number))
      WHEN ? IN ('parcel.overdue','parcel.shipped') THEN CAST(tracking_version AS TEXT) ELSE '' END,
      tracking_version FROM parcels WHERE id = ?
    ON CONFLICT(parcel_id,event_type,shipment_key) DO UPDATE SET
      tracking_version=excluded.tracking_version,
      state=CASE WHEN notification_jobs.state='sending' THEN 'sending' ELSE 'waiting' END,
      due_at=CASE WHEN notification_jobs.state='sending' THEN notification_jobs.due_at ELSE 0 END
    WHERE (notification_jobs.state='skipped' AND excluded.event_type='parcel.overdue')
       OR (notification_jobs.state != 'sent' AND excluded.event_type='parcel.delivered'
           AND notification_jobs.tracking_version <> excluded.tracking_version)
    RETURNING id`
    )
    .get(id, event, event, event, parcelId) as { id: string } | undefined;
  return result?.id ?? null;
}

type Options = {
  overrideUrl?: string;
  overrideSecret?: string;
  requestUrl?: string;
  force?: boolean;
};

export async function dispatchWebhook(
  eventType: WebhookEventType,
  parcelId: string | null,
  extraPayload?: Options
) {
  if (!parcelId || eventType === "webhook.test") return deliver(eventType, null, extraPayload);
  const id = enqueueNotification(eventType, parcelId);
  return id ? sendJob(id, false, extraPayload?.requestUrl) : null;
}

const MAX_ATTEMPTS = 4;
export async function sendJob(
  id: string,
  manual = false,
  requestUrl?: string,
  dueThrough = Date.now()
): Promise<WebhookDeliveryDTO | null> {
  const db = getDb();
  const now = Date.now();
  const job = db
    .prepare(
      `UPDATE notification_jobs SET state='sending', attempts=attempts+1, due_at=?
    WHERE id=? AND ((state='waiting' AND (due_at<=? OR ?=1))
      OR (state='failed' AND ?=1) OR (state='sending' AND due_at<=?)) RETURNING *`
    )
    .get(now + 120000, id, dueThrough, +manual, +manual, now) as
    | (Job & { attempts: number })
    | undefined;
  if (!job) return null;
  const result = await deliver(job.event_type, job.parcel_id, { requestUrl }, job);
  const success = result?.status === "success";
  const next = !result
    ? "skipped"
    : success
      ? "sent"
      : job.attempts >= MAX_ATTEMPTS
        ? "failed"
        : "waiting";
  db.transaction(() => {
    const saved = db
      .prepare(
        `UPDATE notification_jobs SET state=?, due_at=?
      WHERE id=? AND state='sending' AND attempts=?`
      )
      .run(next, Date.now() + 15 * 60000, id, job.attempts);
    if (saved.changes && success && job.event_type === "parcel.overdue") {
      const time = new Date().toISOString();
      const marked = db
        .prepare(
          `UPDATE parcels SET overdue_notified_at=?,updated_at=?
        WHERE id=? AND status='in_transit' AND tracking_version=? AND overdue_notified_at IS NULL`
        )
        .run(time, time, job.parcel_id, job.tracking_version);
      if (marked.changes)
        logParcelEvent(
          job.parcel_id,
          "overdue_notified",
          "Hệ thống",
          "Đã gửi nhắc quá hạn chưa xác nhận"
        );
    }
  })();
  return result;
}

export async function retryPendingWebhooks(now = Date.now()) {
  const jobs = getDb()
    .prepare(
      `SELECT id FROM notification_jobs WHERE state IN ('waiting','sending')
    AND due_at<=? ORDER BY due_at LIMIT 30`
    )
    .all(now) as { id: string }[];
  for (const job of jobs) await sendJob(job.id, false, undefined, now);
}

async function deliver(
  eventType: WebhookEventType,
  parcelId: string | null,
  extraPayload?: Options,
  job?: Job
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
          `SELECT id, code, title, status_token, tracking_only, sender_name, sender_unit, recipient_dept, tracking_number, carrier,
                  shipping_fee, tracking_milestone, tracking_events_json, tracking_version, overdue_notified_at,
                  sent_at, status, overdue_days, confirmed_at, confirmed_by_name,
                  confirmed_by_dept, confirm_method, confirm_note
           FROM parcels WHERE id = ?`
        )
        .get(parcelId) as ParcelWebhookRow | undefined) || null;
    if (parcel?.tracking_only) {
      parcel = { ...parcel, sender_name: "", sender_unit: "", recipient_dept: "", shipping_fee: null, carrier: "" };
    }
    if (parcel) {
      items = db
        .prepare(
          `SELECT title, quantity, is_checked FROM parcel_items
           WHERE parcel_id = ? ORDER BY sort_order ASC, rowid ASC`
        )
        .all(parcelId) as ItemWebhookRow[];
    }
  }

  if (job) {
    if (!parcel) return null;
    if (
      eventType === "parcel.delivered" ||
      eventType === "parcel.shipped" ||
      eventType === "parcel.overdue"
    ) {
      if (parcel.tracking_version !== job.tracking_version || parcel.status === "cancelled")
        return null;
      if (parcel.tracking_only && eventType !== "parcel.delivered") return null;
      if (eventType === "parcel.delivered" && parcel.tracking_milestone !== "delivered")
        return null;
      if (
        eventType === "parcel.overdue" &&
        (parcel.status !== "in_transit" ||
          parcel.overdue_notified_at ||
          !parcel.sent_at ||
          computeElapsedDays(parcel.sent_at, settings.overdueBusinessDaysOnly) <
            parcel.overdue_days)
      )
        return null;
    }
  }
  const appUrl = resolveAppBaseUrl(extraPayload?.requestUrl);
  const deliveryId = job?.id ?? crypto.randomUUID();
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
    const missingItems = items.filter((i) => i.is_checked !== 1);
    payload.parcel = {
      id: parcel.id,
      code: parcel.code,
      title: parcel.title,
      status: parcel.status,
      sender_name: parcel.sender_name,
      sender_unit: parcel.sender_unit,
      sender_display: formatSenderDisplay(parcel.sender_name, parcel.sender_unit),
      recipient_dept: parcel.recipient_dept,
      tracking_number: parcel.tracking_number,
      carrier: parcel.carrier,
      shipping_fee: parcel.shipping_fee,
      delivered_at: deliveryTime(parcel),
      tracking_url: buildTrackingUrl(parcel.tracking_number, parcel.carrier),
      sent_at: parcel.sent_at,
      overdue_days: parcel.overdue_days,
      elapsed_days: elapsedDays,
      item_count: items.length,
      checked_count: checkedCount,
      detail_url: appUrl
        ? `${appUrl}${parcel.status_token ? `/s/${parcel.status_token}` : `/parcels/${parcel.id}`}`
        : null,
      items: items.map((it) => ({
        title: it.title,
        quantity: it.quantity,
        is_checked: it.is_checked === 1,
      })),
    };

    if (eventType === "parcel.confirmed" || eventType === "parcel.confirmed_partial") {
      const proofRow = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM attachments WHERE parcel_id = ? AND kind = 'confirm_proof'"
        )
        .get(parcel.id) as { cnt: number } | undefined;
      const proofCount = Number(proofRow?.cnt ?? 0);

      payload.confirmation = {
        method: parcel.confirm_method || "qr",
        confirmed_at: parcel.confirmed_at,
        confirmed_by_name: parcel.confirmed_by_name,
        confirmed_by_dept: parcel.confirmed_by_dept,
        note: parcel.confirm_note,
        is_complete: checkedCount === items.length,
        checked_count: checkedCount,
        total_count: items.length,
        missing_count: missingItems.length,
        missing_items: missingItems.map((it) => ({
          title: it.title,
          quantity: it.quantity,
        })),
        proof_count: proofCount,
        action_needed: checkedCount < items.length ? "supplement_missing_items" : "none",
      };
    }
  } else if (isTest) {
    const sampleSenderName = settings.defaultSenderName || "Nguyễn Hoàng Hải";
    const sampleSenderUnit = settings.defaultSenderUnit || "Đài Tuy Hòa";
    payload.parcel = {
      id: "test-parcel-id",
      code: "EMS-TEST-0001",
      title: "Hồ sơ kiểm tra tích hợp Webhook",
      status: "confirmed",
      sender_name: sampleSenderName,
      sender_unit: sampleSenderUnit,
      sender_display: formatSenderDisplay(sampleSenderName, sampleSenderUnit),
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

export async function retryWebhookDelivery(existingId: string): Promise<WebhookDeliveryDTO | null> {
  const row = getDb()
    .prepare(
      `SELECT payload_json,event_type FROM webhook_deliveries WHERE id=? AND status='failed'`
    )
    .get(existingId) as { payload_json: string; event_type: string } | undefined;
  if (!row) return null;
  if (row.event_type === "webhook.test") return dispatchWebhook("webhook.test", null);
  const id = JSON.parse(row.payload_json).delivery_id;
  return typeof id === "string" ? sendJob(id, true) : null;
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
