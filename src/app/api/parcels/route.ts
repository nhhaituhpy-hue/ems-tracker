import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  generateConfirmToken,
  generateParcelCode,
  generateStatusToken,
  getParcelDetail,
  listParcels,
  normalizeTrackingNumber,
  trackingConflict,
  logParcelEvent,
} from "@/lib/parcels";
import { getSettings } from "@/lib/settings";
import { dispatchWebhook } from "@/lib/webhook";
import { trackingWarnings } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") || "all";
  const q = searchParams.get("q") || "";
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  const unit = searchParams.get("unit") || "all";
  const dateField =
    searchParams.get("dateField") === "confirmed" ? "confirmed" : "activity";
  const overdueOnly = searchParams.get("overdueOnly") === "true";

  const result = listParcels(
    { status, q, from, to, overdueOnly, unit, dateField },
    auth.user
  );
  return NextResponse.json({ ...result, trackingWarnings: trackingWarnings(auth.user.role) });
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  let body: {
    title?: string;
    senderName?: string;
    senderUnit?: string;
    senderPhone?: string;
    senderAddress?: string;
    recipientDept?: string;
    recipientContact?: string;
    recipientPhone?: string;
    recipientAddress?: string;
    notes?: string;
    trackingNumber?: string;
    carrier?: string;
    shippingFee?: number | null;
    sentAt?: string | null;
    overdueDays?: number;
    items?: Array<{ title?: string; quantity?: number; note?: string }>;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const title = (body.title || "").trim();
  if (!title) {
    return NextResponse.json(
      { error: "Vui lòng nhập tiêu đề / nội dung chính của bưu kiện." },
      { status: 400 }
    );
  }

  const cleanItems = (Array.isArray(body.items) ? body.items : [])
    .map((it) => ({
      title: (it.title || "").trim(),
      quantity:
        typeof it.quantity === "number" && Number.isFinite(it.quantity)
          ? Math.max(1, Math.min(999, Math.round(it.quantity)))
          : 1,
      note: (it.note || "").trim(),
    }))
    .filter((it) => it.title.length > 0);

  if (cleanItems.length === 0) {
    return NextResponse.json(
      { error: "Cần ít nhất 1 đầu mục tài liệu trong checklist." },
      { status: 400 }
    );
  }

  const settings = getSettings();
  const db = getDb();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const confirmToken = generateConfirmToken();
  const statusToken = generateStatusToken();
  if (body.trackingNumber != null && typeof body.trackingNumber !== "string") {
    return NextResponse.json({ error: "Mã vận đơn không hợp lệ." }, { status: 400 });
  }
  const trackingNumber = normalizeTrackingNumber(body.trackingNumber ?? "");
  const hasTracking = trackingNumber.length > 0;
  const status = hasTracking ? "in_transit" : "draft";
  const sentAt = hasTracking ? body.sentAt || now : null;
  const overdueDays =
    typeof body.overdueDays === "number" &&
    Number.isFinite(body.overdueDays) &&
    body.overdueDays >= 1
      ? Math.min(90, Math.round(body.overdueDays))
      : settings.defaultOverdueDays;

  const insertTx = db.transaction(() => {
    const conflict = trackingConflict(trackingNumber, auth.user, id);
    if (conflict) return conflict;
    const code = generateParcelCode();
    db.prepare(
      `INSERT INTO parcels (
         id, code, title,
         sender_name, sender_unit, sender_phone, sender_address,
         recipient_dept, recipient_contact, recipient_phone, recipient_address,
         notes, status, tracking_number, carrier, shipping_fee, sent_at,
         overdue_days, confirm_token, status_token, created_by, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      code,
      title,
      (body.senderName ?? settings.defaultSenderName ?? auth.user.displayName).trim(),
      (body.senderUnit ?? (auth.user.unit || settings.defaultSenderUnit) ?? "").trim(),
      (body.senderPhone ?? settings.defaultSenderPhone ?? "").trim(),
      (body.senderAddress ?? settings.defaultSenderAddress ?? "").trim(),
      (body.recipientDept ?? settings.defaultRecipientDept ?? "Đội Hành chính Tổng hợp").trim(),
      (body.recipientContact || "").trim(),
      (body.recipientPhone ?? settings.defaultRecipientPhone ?? "").trim(),
      (body.recipientAddress ?? settings.defaultRecipientAddress ?? "").trim(),
      (body.notes || "").trim(),
      status,
      trackingNumber,
      (body.carrier || "EMS").trim() || "EMS",
      typeof body.shippingFee === "number" && Number.isFinite(body.shippingFee)
        ? Math.max(0, Math.round(body.shippingFee))
        : null,
      sentAt,
      overdueDays,
      confirmToken,
      statusToken,
      auth.user.id,
      now,
      now
    );

    const insertItem = db.prepare(
      `INSERT INTO parcel_items (id, parcel_id, sort_order, title, quantity, note, is_checked, checked_note)
       VALUES (?, ?, ?, ?, ?, ?, 0, '')`
    );
    cleanItems.forEach((item, idx) => {
      insertItem.run(
        crypto.randomUUID(),
        id,
        idx,
        item.title,
        item.quantity,
        item.note
      );
    });
  });

  const error = insertTx.immediate();
  if (error) return NextResponse.json({ error }, { status: 409 });

  logParcelEvent(
    id,
    "created",
    auth.user.displayName,
    `Tạo bưu kiện mới với ${cleanItems.length} đầu mục tài liệu`,
    hasTracking ? { trackingNumber } : undefined
  );

  if (hasTracking) {
    logParcelEvent(
      id,
      "shipped",
      auth.user.displayName,
      `Cập nhật mã vận đơn ${trackingNumber}`
    );
  }

  try {
    await dispatchWebhook("parcel.created", id, { requestUrl: req.url });
    if (hasTracking) {
      await dispatchWebhook("parcel.shipped", id, { requestUrl: req.url });
    }
  } catch {
    // Do not fail creation on webhook issues
  }

  const parcel = await getParcelDetail(id, req.url, auth.user.role);
  return NextResponse.json({ parcel }, { status: 201 });
}
