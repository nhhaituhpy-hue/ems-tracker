import { shippingDate } from "@/lib/shipping-date";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { canAccessParcel, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  generateConfirmToken,
  generateStatusToken,
  getParcelDetail,
  logParcelEvent,
  normalizeTrackingNumber,
  trackingConflict,
} from "@/lib/parcels";
import { deleteUploadFile } from "@/lib/storage";
import { dispatchWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parcel = await getParcelDetail(id, req.url, auth.user.role);
  if (!parcel) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, parcel)) {
    return NextResponse.json(
      { error: "Bạn không có quyền truy cập bưu kiện này." },
      { status: 403 }
    );
  }
  return NextResponse.json({ parcel });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();

  let body: {
    upgradeToFull?: boolean;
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
    sentDate?: string | null;
    overdueDays?: number;
    items?: Array<{
      id?: string;
      title?: string;
      quantity?: number;
      note?: string;
    }>;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT * FROM parcels WHERE id = ?")
    .get(id) as
    | {
        id: string;
        status: string;
        tracking_only: number;
        tracking_number: string;
        carrier: string;
        shipping_fee: number | null;
        sent_at: string | null;
        postal_accepted_at: string | null;
        overdue_days: number;
        title: string;
        sender_name: string;
        sender_unit: string;
        sender_phone: string;
        sender_address: string;
        recipient_dept: string;
        recipient_contact: string;
        recipient_phone: string;
        recipient_address: string;
        notes: string;
        created_by: string | null;
      }
    | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, existing)) {
    return NextResponse.json(
      { error: "Bạn không có quyền chỉnh sửa bưu kiện này." },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  const upgrade = body?.upgradeToFull === true;
  if (Boolean(existing.tracking_only) !== upgrade || (upgrade && existing.status !== "in_transit")) {
    return NextResponse.json({ error: "Vui lòng kiểm tra lại loại vận đơn và tải lại trang." }, { status: 409 });
  }
  const meaningful = (value: unknown) => {
    if (typeof value !== "string" || !/[\p{L}\p{N}]/u.test(value)) return false;
    const key = normalizeTrackingNumber(value);
    return key !== normalizeTrackingNumber(existing.tracking_number) && key !== normalizeTrackingNumber(existing.title);
  };
  if (upgrade && (
    body.trackingNumber !== undefined || body.sentAt !== undefined || body.sentDate !== undefined ||
    !meaningful(body.title) || !Array.isArray(body.items) ||
    !body.items.length || body.items.some(it => !meaningful(it?.title))
  )) {
    return NextResponse.json({ error: "Nhập tiêu đề và danh mục hồ sơ. Không đổi mã hoặc ngày gửi khi nâng cấp." }, { status: 400 });
  }
  const isEditableContent =
    existing.status === "draft" || existing.status === "in_transit";

  if (body.trackingNumber !== undefined && typeof body.trackingNumber !== "string") {
    return NextResponse.json({ error: "Mã vận đơn không hợp lệ." }, { status: 400 });
  }
  const normalized = normalizeTrackingNumber(body.trackingNumber ?? existing.tracking_number);
  const nextTracking = normalized === normalizeTrackingNumber(existing.tracking_number)
    ? existing.tracking_number
    : normalized;
  const nextCarrier =
    body.carrier !== undefined
      ? body.carrier.trim() || "EMS"
      : existing.carrier;
  const nextFee =
    body.shippingFee !== undefined
      ? body.shippingFee === null
        ? null
        : Number.isFinite(body.shippingFee)
          ? Math.max(0, Math.round(body.shippingFee))
          : existing.shipping_fee
      : existing.shipping_fee;
  const nextOverdueDays =
    body.overdueDays !== undefined && Number.isFinite(body.overdueDays)
      ? Math.min(90, Math.max(1, Math.round(body.overdueDays)))
      : existing.overdue_days;

  const changedNumber = nextTracking !== existing.tracking_number;
  const printed = shippingDate(body.sentDate);
  if (body.sentDate != null && !printed) {
    return NextResponse.json({ error: "Ngày gửi không hợp lệ hoặc nằm trong tương lai." }, { status: 400 });
  }
  const transitionedToShipped = existing.status === "draft" && !!nextTracking;
  const nextStatus = transitionedToShipped ? "in_transit" : existing.status;
  const nextSentAt = nextTracking
    ? (!changedNumber && existing.postal_accepted_at) || printed || body.sentAt || (changedNumber ? null : existing.sent_at) || now
    : existing.sent_at;

  const removedAttachmentFiles: string[] = [];

  const updateTx = db.transaction(() => {
    const conflict = trackingConflict(normalized, auth.user, id);
    if (conflict) return conflict;
    if (upgrade) {
      // Rotate the group view-only link before exposing the new internal checklist.
      const converted = db.prepare(`UPDATE parcels SET tracking_only=0, confirm_token=?, status_token=?, created_by=?
        WHERE id=? AND tracking_only=1 AND status='in_transit' AND tracking_number=?`)
        .run(generateConfirmToken(), generateStatusToken(), auth.user.id, id, existing.tracking_number);
      if (!converted.changes) return "Vận đơn đã thay đổi. Vui lòng tải lại trang.";
      logParcelEvent(id, "upgraded", auth.user.displayName, "Nâng cấp vận đơn thành hồ sơ có QR");
    }
    db.prepare(
      `UPDATE parcels
       SET title = ?,
           sender_name = ?,
           sender_unit = ?,
           sender_phone = ?,
           sender_address = ?,
           recipient_dept = ?,
           recipient_contact = ?,
           recipient_phone = ?,
           recipient_address = ?,
           notes = ?,
           status = ?,
           tracking_number = ?,
           carrier = ?,
           shipping_fee = ?,
           sent_at = ?,
           overdue_days = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      body.title !== undefined && isEditableContent
        ? body.title.trim() || existing.title
        : existing.title,
      body.senderName !== undefined && isEditableContent
        ? body.senderName.trim()
        : existing.sender_name,
      body.senderUnit !== undefined && isEditableContent
        ? body.senderUnit.trim()
        : existing.sender_unit,
      body.senderPhone !== undefined && isEditableContent
        ? body.senderPhone.trim()
        : existing.sender_phone,
      body.senderAddress !== undefined && isEditableContent
        ? body.senderAddress.trim()
        : existing.sender_address,
      body.recipientDept !== undefined && isEditableContent
        ? body.recipientDept.trim()
        : existing.recipient_dept,
      body.recipientContact !== undefined && isEditableContent
        ? body.recipientContact.trim()
        : existing.recipient_contact,
      body.recipientPhone !== undefined && isEditableContent
        ? body.recipientPhone.trim()
        : existing.recipient_phone,
      body.recipientAddress !== undefined && isEditableContent
        ? body.recipientAddress.trim()
        : existing.recipient_address,
      body.notes !== undefined ? body.notes.trim() : existing.notes,
      nextStatus,
      nextTracking,
      nextCarrier,
      nextFee,
      nextSentAt,
      nextOverdueDays,
      now,
      id
    );

    if (Array.isArray(body.items) && isEditableContent) {
      const cleanItems = body.items
        .map((it) => ({
          id: it.id?.trim() || "",
          title: (it.title || "").trim(),
          quantity:
            typeof it.quantity === "number" && Number.isFinite(it.quantity)
              ? Math.max(1, Math.min(999, Math.round(it.quantity)))
              : 1,
          note: (it.note || "").trim(),
        }))
        .filter((it) => it.title.length > 0);

      if (cleanItems.length > 0) {
        const existingItemRows = db
          .prepare("SELECT id FROM parcel_items WHERE parcel_id = ?")
          .all(id) as Array<{ id: string }>;
        const existingIds = new Set(existingItemRows.map((r) => r.id));
        const keptIds = new Set<string>();

        const updateItem = db.prepare(
          `UPDATE parcel_items SET sort_order = ?, title = ?, quantity = ?, note = ?
           WHERE id = ? AND parcel_id = ?`
        );
        const insertItem = db.prepare(
          `INSERT INTO parcel_items (id, parcel_id, sort_order, title, quantity, note, is_checked, checked_note)
           VALUES (?, ?, ?, ?, ?, ?, 0, '')`
        );

        cleanItems.forEach((it, idx) => {
          if (it.id && existingIds.has(it.id)) {
            keptIds.add(it.id);
            updateItem.run(idx, it.title, it.quantity, it.note, it.id, id);
          } else {
            const newItemId = crypto.randomUUID();
            keptIds.add(newItemId);
            insertItem.run(newItemId, id, idx, it.title, it.quantity, it.note);
          }
        });

        const deleteItem = db.prepare("DELETE FROM parcel_items WHERE id = ? AND parcel_id = ?");
        const getFiles = db.prepare(
          "SELECT storage_filename FROM attachments WHERE parcel_item_id = ?"
        );
        for (const oldId of existingIds) {
          if (!keptIds.has(oldId)) {
            const files = getFiles.all(oldId) as Array<{ storage_filename: string }>;
            for (const f of files) removedAttachmentFiles.push(f.storage_filename);
            deleteItem.run(oldId, id);
          }
        }
      }
    }
  });

  const error = updateTx.immediate();
  if (error) return NextResponse.json({ error }, { status: 409 });

  for (const filename of removedAttachmentFiles) {
    deleteUploadFile(filename);
  }

  if (transitionedToShipped) {
    logParcelEvent(
      id,
      "shipped",
      auth.user.displayName,
      `Đã gửi bưu kiện với mã vận đơn ${nextTracking} (${nextCarrier})`,
      { trackingNumber: nextTracking, carrier: nextCarrier, shippingFee: nextFee }
    );
    try {
      await dispatchWebhook("parcel.shipped", id, { requestUrl: req.url });
    } catch {
      // ignore webhook error
    }
  } else if (nextTracking !== existing.tracking_number && nextTracking.length > 0) {
    logParcelEvent(
      id,
      "tracking_updated",
      auth.user.displayName,
      `Cập nhật mã vận đơn: ${nextTracking}`,
      { trackingNumber: nextTracking, carrier: nextCarrier, shippingFee: nextFee }
    );
  } else {
    logParcelEvent(
      id,
      "updated",
      auth.user.displayName,
      "Cập nhật thông tin bưu kiện"
    );
  }

  const parcel = await getParcelDetail(id, req.url, auth.user.role);
  return NextResponse.json({ parcel });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();

  const existing = db
    .prepare("SELECT id, status, created_by FROM parcels WHERE id = ?")
    .get(id) as
    | { id: string; status: string; created_by: string | null }
    | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }

  const isAdmin = auth.user.role === "admin";
  const isOwnerDraft =
    existing.created_by === auth.user.id && existing.status === "draft";

  if (!isAdmin && !isOwnerDraft) {
    return NextResponse.json(
      { error: "Chỉ Quản trị viên hoặc người tạo (khi bưu kiện còn Chờ gửi) mới được xóa." },
      { status: 403 }
    );
  }

  const files = db
    .prepare("SELECT storage_filename FROM attachments WHERE parcel_id = ?")
    .all(id) as Array<{ storage_filename: string }>;

  db.prepare("DELETE FROM parcels WHERE id = ?").run(id);
  for (const f of files) {
    deleteUploadFile(f.storage_filename);
  }

  return NextResponse.json({ ok: true });
}
