import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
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
      "SELECT storage_filename, original_filename, mime_type FROM attachments WHERE id = ?"
    )
    .get(id) as
    | {
        storage_filename: string;
        original_filename: string;
        mime_type: string;
      }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "Không tìm thấy ảnh" }, { status: 404 });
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
    .prepare("SELECT storage_filename FROM attachments WHERE id = ?")
    .get(id) as { storage_filename: string } | undefined;

  if (!row) {
    return NextResponse.json({ error: "Không tìm thấy ảnh" }, { status: 404 });
  }

  db.prepare("DELETE FROM attachments WHERE id = ?").run(id);
  deleteUploadFile(row.storage_filename);
  return NextResponse.json({ ok: true });
}
