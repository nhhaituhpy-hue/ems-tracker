import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { readUploadFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string; attachmentId: string }> }
) {
  const { token, attachmentId } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Không hợp lệ" }, { status: 404 });
  }

  const db = getDb();
  const parcel = db
    .prepare("SELECT id, status FROM parcels WHERE confirm_token = ?")
    .get(token) as { id: string; status: string } | undefined;

  if (!parcel) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }

  // Immediately lock document images once the QR token has been consumed or cancelled
  if (parcel.status !== "draft" && parcel.status !== "in_transit") {
    return NextResponse.json(
      { error: "Mã QR đã hết hiệu lực nên ảnh hồ sơ đã được khóa." },
      { status: 410 }
    );
  }

  const att = db
    .prepare(
      `SELECT storage_filename, mime_type
       FROM attachments
       WHERE id = ? AND parcel_id = ? AND kind IN ('parcel_overview', 'item_reference')`
    )
    .get(attachmentId, parcel.id) as
    | { storage_filename: string; mime_type: string }
    | undefined;

  if (!att) {
    return NextResponse.json({ error: "Không tìm thấy ảnh" }, { status: 404 });
  }

  const buffer = readUploadFile(att.storage_filename);
  if (!buffer) {
    return NextResponse.json({ error: "Tệp ảnh không tồn tại" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": att.mime_type,
      "Content-Length": String(buffer.length),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
