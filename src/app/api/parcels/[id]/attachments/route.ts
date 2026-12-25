import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { canAccessParcel, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { saveUploadBuffer } from "@/lib/storage";
import type { AttachmentDTO, AttachmentKind } from "@/lib/types";

export const dynamic = "force-dynamic";

const ALLOWED_KINDS = new Set<AttachmentKind>([
  "parcel_overview",
  "item_reference",
  "shipping_receipt",
  "confirm_proof",
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const parcel = db
    .prepare("SELECT id, created_by, sender_unit FROM parcels WHERE id = ?")
    .get(id) as
    | { id: string; created_by: string | null; sender_unit: string }
    | undefined;

  if (!parcel) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, parcel)) {
    return NextResponse.json(
      { error: "Bạn không có quyền tải ảnh lên bưu kiện này." },
      { status: 403 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Không đọc được dữ liệu ảnh tải lên" }, { status: 400 });
  }

  const kindRaw = String(formData.get("kind") || "parcel_overview") as AttachmentKind;
  if (!ALLOWED_KINDS.has(kindRaw)) {
    return NextResponse.json({ error: "Loại ảnh đính kèm không hợp lệ" }, { status: 400 });
  }

  const parcelItemIdRaw = formData.get("parcelItemId");
  const parcelItemId =
    parcelItemIdRaw && typeof parcelItemIdRaw === "string" && parcelItemIdRaw.trim()
      ? parcelItemIdRaw.trim()
      : null;

  if (kindRaw === "item_reference") {
    if (!parcelItemId) {
      return NextResponse.json(
        { error: "Thiếu mã đầu mục checklist cho ảnh tham khảo." },
        { status: 400 }
      );
    }
    const item = db
      .prepare("SELECT id FROM parcel_items WHERE id = ? AND parcel_id = ?")
      .get(parcelItemId, id);
    if (!item) {
      return NextResponse.json(
        { error: "Không tìm thấy đầu mục checklist trong bưu kiện này." },
        { status: 404 }
      );
    }
  }

  const files = formData
    .getAll("files")
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);

  if (files.length === 0) {
    return NextResponse.json({ error: "Chưa chọn tệp ảnh nào." }, { status: 400 });
  }
  if (files.length > 10) {
    return NextResponse.json(
      { error: "Mỗi lần chỉ tải tối đa 10 ảnh." },
      { status: 400 }
    );
  }

  const created: AttachmentDTO[] = [];
  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    `INSERT INTO attachments
       (id, parcel_id, parcel_item_id, kind, storage_filename, original_filename, mime_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const file of files) {
    try {
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const saved = saveUploadBuffer(buffer, file.type || "image/jpeg");
      const attId = crypto.randomUUID();
      const originalName = (file.name || "image").slice(0, 180);

      insertStmt.run(
        attId,
        id,
        kindRaw === "item_reference" ? parcelItemId : null,
        kindRaw,
        saved.storageFilename,
        originalName,
        saved.normalizedMime,
        saved.sizeBytes,
        now
      );

      created.push({
        id: attId,
        parcelId: id,
        parcelItemId: kindRaw === "item_reference" ? parcelItemId : null,
        kind: kindRaw,
        originalFilename: originalName,
        mimeType: saved.normalizedMime,
        sizeBytes: saved.sizeBytes,
        createdAt: now,
        url: `/api/attachments/${attId}`,
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Không thể lưu ảnh đính kèm",
          uploaded: created,
        },
        { status: 400 }
      );
    }
  }

  return NextResponse.json({ attachments: created }, { status: 201 });
}
