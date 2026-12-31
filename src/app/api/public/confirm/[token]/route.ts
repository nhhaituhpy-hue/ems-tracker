import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { logParcelEvent } from "@/lib/parcels";
import { checkRateLimit } from "@/lib/rate-limit";
import { saveUploadBuffer } from "@/lib/storage";
import type { ConfirmMethod, PublicConfirmResponse } from "@/lib/types";
import { dispatchWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

interface ParcelPublicRow {
  id: string;
  code: string;
  title: string;
  sender_name: string;
  sender_unit: string;
  recipient_dept: string;
  tracking_number: string;
  carrier: string;
  sent_at: string | null;
  status: "draft" | "in_transit" | "confirmed" | "partial" | "cancelled";
  confirmed_at: string | null;
  confirmed_by_name: string;
  confirmed_by_dept: string;
  confirm_method: ConfirmMethod | null;
  created_at: string;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`public-confirm-read:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Quá nhiều lượt truy cập, vui lòng thử lại sau ít phút." },
      { status: 429 }
    );
  }

  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Mã QR không hợp lệ." }, { status: 404 });
  }

  const db = getDb();
  const parcel = db
    .prepare(
      `SELECT id, code, title, sender_name, sender_unit, recipient_dept, tracking_number, carrier,
              sent_at, status, confirmed_at, confirmed_by_name,
              confirmed_by_dept, confirm_method, created_at
       FROM parcels
       WHERE tracking_only = 0 AND confirm_token = ?`
    )
    .get(token) as ParcelPublicRow | undefined;

  if (!parcel) {
    return NextResponse.json(
      { error: "Không tìm thấy bưu kiện tương ứng với mã QR này." },
      { status: 404 }
    );
  }

  if (parcel.status === "cancelled") {
    const resp: PublicConfirmResponse = {
      state: "cancelled",
      code: parcel.code,
    };
    return NextResponse.json(resp, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (parcel.status === "confirmed" || parcel.status === "partial") {
    const resp: PublicConfirmResponse = {
      state: "already_confirmed",
      code: parcel.code,
      status: parcel.status,
      confirmedAt: parcel.confirmed_at || "",
      confirmedByName: parcel.confirmed_by_name,
      confirmedByDept: parcel.confirmed_by_dept,
      confirmMethod: parcel.confirm_method || "qr",
    };
    return NextResponse.json(resp, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const items = db
    .prepare(
      `SELECT id, sort_order, title, quantity, note
       FROM parcel_items
       WHERE parcel_id = ?
       ORDER BY sort_order ASC, rowid ASC`
    )
    .all(parcel.id) as Array<{
    id: string;
    sort_order: number;
    title: string;
    quantity: number;
    note: string;
  }>;

  const attachments = db
    .prepare(
      `SELECT id, parcel_item_id, original_filename
       FROM attachments
       WHERE parcel_id = ? AND kind = 'item_reference'
       ORDER BY created_at ASC`
    )
    .all(parcel.id) as Array<{
    id: string;
    parcel_item_id: string | null;
    original_filename: string;
  }>;

  const itemAtts = new Map<
    string,
    Array<{ id: string; originalFilename: string; url: string }>
  >();

  for (const att of attachments) {
    if (!att.parcel_item_id) continue;
    const entry = {
      id: att.id,
      originalFilename: att.original_filename,
      url: `/api/public/confirm/${encodeURIComponent(token)}/attachments/${att.id}`,
    };
    const list = itemAtts.get(att.parcel_item_id) || [];
    list.push(entry);
    itemAtts.set(att.parcel_item_id, list);
  }

  const resp: PublicConfirmResponse = {
    state: "active",
    parcel: {
      code: parcel.code,
      title: parcel.title,
      senderName: parcel.sender_name,
      senderUnit: parcel.sender_unit,
      recipientDept: parcel.recipient_dept,
      trackingNumber: parcel.tracking_number,
      carrier: parcel.carrier,
      sentAt: parcel.sent_at,
      createdAt: parcel.created_at,
    },
    items: items.map((it) => ({
      id: it.id,
      sortOrder: it.sort_order,
      title: it.title,
      quantity: it.quantity,
      note: it.note,
      attachments: itemAtts.get(it.id) || [],
    })),
  };

  return NextResponse.json(resp, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`public-confirm-submit:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Quá nhiều lượt gửi xác nhận, vui lòng thử lại sau." },
      { status: 429 }
    );
  }

  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Mã QR không hợp lệ." }, { status: 404 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
  }

  const confirmedByName = String(formData.get("confirmedByName") || "").trim();
  const confirmedByDept = String(formData.get("confirmedByDept") || "").trim();
  const note = String(formData.get("note") || "").trim();
  const checkedRaw = String(formData.get("checkedItemIds") || "[]");

  if (!confirmedByName) {
    return NextResponse.json(
      { error: "Vui lòng nhập họ tên người nhận hồ sơ." },
      { status: 400 }
    );
  }

  let checkedItemIds: string[] = [];
  try {
    const parsed = JSON.parse(checkedRaw);
    if (Array.isArray(parsed)) {
      checkedItemIds = parsed.map((x) => String(x));
    }
  } catch {
    return NextResponse.json(
      { error: "Danh sách kiểm tra không hợp lệ." },
      { status: 400 }
    );
  }

  const db = getDb();
  const parcel = db
    .prepare(
      `SELECT id, code, status, recipient_dept, confirmed_at
       FROM parcels WHERE tracking_only = 0 AND confirm_token = ?`
    )
    .get(token) as
    | {
        id: string;
        code: string;
        status: string;
        recipient_dept: string;
        confirmed_at: string | null;
      }
    | undefined;

  if (!parcel) {
    return NextResponse.json(
      { error: "Không tìm thấy bưu kiện tương ứng với mã QR này." },
      { status: 404 }
    );
  }
  if (parcel.status === "cancelled") {
    return NextResponse.json(
      { error: "Bưu kiện này đã bị hủy, không thể xác nhận." },
      { status: 410 }
    );
  }
  if (parcel.status !== "draft" && parcel.status !== "in_transit") {
    return NextResponse.json(
      { error: "Mã QR này đã được xác nhận trước đó và đã hết hiệu lực." },
      { status: 409 }
    );
  }

  const items = db
    .prepare("SELECT id FROM parcel_items WHERE parcel_id = ?")
    .all(parcel.id) as Array<{ id: string }>;
  const validItemIds = new Set(items.map((i) => i.id));
  const checkedSet = new Set(
    checkedItemIds.filter((itemId) => validItemIds.has(itemId))
  );

  const isComplete = checkedSet.size === items.length;
  const nextStatus: "confirmed" | "partial" = isComplete ? "confirmed" : "partial";

  if (!isComplete && !note) {
    return NextResponse.json(
      {
        error:
          "Bạn chưa tick đủ tất cả đầu mục. Vui lòng nhập ghi chú mô tả phần thiếu hoặc hư hỏng.",
      },
      { status: 400 }
    );
  }

  const proofFiles = formData
    .getAll("proofImages")
    .filter((entry): entry is File => entry instanceof File && entry.size > 0)
    .slice(0, 3);

  const savedProofs: Array<{
    storageFilename: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
  }> = [];

  for (const file of proofFiles) {
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const saved = saveUploadBuffer(buf, file.type || "image/jpeg");
      savedProofs.push({
        storageFilename: saved.storageFilename,
        originalFilename: (file.name || "proof").slice(0, 180),
        mimeType: saved.normalizedMime,
        sizeBytes: saved.sizeBytes,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Ảnh minh chứng không hợp lệ (tối đa 5MB/ảnh).",
        },
        { status: 400 }
      );
    }
  }

  const now = new Date().toISOString();
  const userAgent = (req.headers.get("user-agent") || "").slice(0, 300);

  const confirmTx = db.transaction(() => {
    const info = db
      .prepare(
        `UPDATE parcels
         SET status = ?,
             token_revoked_at = ?,
             confirmed_at = ?,
             confirmed_by_name = ?,
             confirmed_by_dept = ?,
             confirm_method = 'qr',
             confirm_note = ?,
             confirm_ip = ?,
             confirm_user_agent = ?,
             updated_at = ?
         WHERE id = ?
           AND status IN ('draft', 'in_transit')
           AND confirmed_at IS NULL`
      )
      .run(
        nextStatus,
        now,
        now,
        confirmedByName,
        confirmedByDept || parcel.recipient_dept,
        note,
        ip,
        userAgent,
        now,
        parcel.id
      );

    if (info.changes === 0) {
      throw new Error("CONFLICT");
    }

    const updateItem = db.prepare(
      "UPDATE parcel_items SET is_checked = ? WHERE id = ? AND parcel_id = ?"
    );
    for (const item of items) {
      updateItem.run(checkedSet.has(item.id) ? 1 : 0, item.id, parcel.id);
    }

    const insertAtt = db.prepare(
      `INSERT INTO attachments
         (id, parcel_id, parcel_item_id, kind, storage_filename, original_filename, mime_type, size_bytes, created_at)
       VALUES (?, ?, NULL, 'confirm_proof', ?, ?, ?, ?, ?)`
    );
    for (const proof of savedProofs) {
      insertAtt.run(
        crypto.randomUUID(),
        parcel.id,
        proof.storageFilename,
        proof.originalFilename,
        proof.mimeType,
        proof.sizeBytes,
        now
      );
    }
  });

  try {
    confirmTx();
  } catch (err) {
    if (err instanceof Error && err.message === "CONFLICT") {
      return NextResponse.json(
        { error: "Mã QR này vừa được xác nhận bởi người khác." },
        { status: 409 }
      );
    }
    throw err;
  }

  logParcelEvent(
    parcel.id,
    "confirmed_qr",
    confirmedByName,
    isComplete
      ? `Xác nhận qua mã QR: ĐÃ NHẬN ĐỦ ${checkedSet.size}/${items.length} mục`
      : `Xác nhận qua mã QR: NHẬN THIẾU ${checkedSet.size}/${items.length} mục`,
    {
      note: note || undefined,
      dept: confirmedByDept || parcel.recipient_dept,
      proofCount: savedProofs.length,
    }
  );

  let webhookStatus: "sent" | "failed" | "disabled" = "disabled";
  try {
    const delivery = await dispatchWebhook(
      isComplete ? "parcel.confirmed" : "parcel.confirmed_partial",
      parcel.id,
      { requestUrl: req.url }
    );
    if (delivery) {
      webhookStatus = delivery.status === "success" ? "sent" : "failed";
    }
  } catch {
    // Confirmation MUST succeed even if webhook target is unreachable
    webhookStatus = "failed";
  }

  const resp: PublicConfirmResponse = {
    state: "already_confirmed",
    code: parcel.code,
    status: nextStatus,
    confirmedAt: now,
    confirmedByName,
    confirmedByDept: confirmedByDept || parcel.recipient_dept,
    confirmMethod: "qr",
    checkedCount: checkedSet.size,
    totalCount: items.length,
    webhookStatus,
  };
  return NextResponse.json(resp, {
    headers: { "Cache-Control": "no-store" },
  });
}
