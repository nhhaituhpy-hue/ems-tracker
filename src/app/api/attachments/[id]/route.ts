import { NextRequest, NextResponse } from "next/server";
import { canAccessParcel, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { deleteUploadFile, readUploadFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT a.storage_filename, a.original_filename, a.mime_type,
              p.created_by, p.sender_unit
       FROM attachments a
       JOIN parcels p ON p.id = a.parcel_id
       WHERE a.id = ?`
    )
    .get(id) as
    | {
        storage_filename: string;
        original_filename: string;
        mime_type: string;
        created_by: string | null;
        sender_unit: string;
      }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "Không tìm thấy ảnh" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, row)) {
    return NextResponse.json(
      { error: "Bạn không có quyền xem ảnh này." },
      { status: 403 }
    );
  }

  const buffer = readUploadFile(row.storage_filename);
  if (!buffer) {
    return NextResponse.json({ error: "Tệp ảnh không tồn tại trên máy chủ" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": row.mime_type,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT a.storage_filename, p.created_by, p.sender_unit
       FROM attachments a
       JOIN parcels p ON p.id = a.parcel_id
       WHERE a.id = ?`
    )
    .get(id) as
    | {
        storage_filename: string;
        created_by: string | null;
        sender_unit: string;
      }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "Không tìm thấy ảnh" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, row)) {
    return NextResponse.json(
      { error: "Bạn không có quyền xóa ảnh này." },
      { status: 403 }
    );
  }

  db.prepare("DELETE FROM attachments WHERE id = ?").run(id);
  deleteUploadFile(row.storage_filename);
  return NextResponse.json({ ok: true });
}
