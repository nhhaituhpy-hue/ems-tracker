import { NextRequest, NextResponse } from "next/server";
import { canAccessParcel, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  generateConfirmToken,
  getParcelDetail,
  logParcelEvent,
} from "@/lib/parcels";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const row = db
    .prepare("SELECT id, status, tracking_only, created_by, sender_unit FROM parcels WHERE id = ?")
    .get(id) as
    | { id: string; status: string; tracking_only: number; created_by: string | null; sender_unit: string }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, row)) {
    return NextResponse.json(
      { error: "Bạn không có quyền truy cập bưu kiện này." },
      { status: 403 }
    );
  }
  if (row.tracking_only) {
    return NextResponse.json({ error: "Cần nâng cấp thành hồ sơ trước khi xác nhận." }, { status: 409 });
  }
  if (row.status !== "draft" && row.status !== "in_transit") {
    return NextResponse.json(
      { error: "Chỉ có thể tạo lại mã QR khi bưu kiện chưa được xác nhận hoặc hủy." },
      { status: 400 }
    );
  }

  const newToken = generateConfirmToken();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE parcels SET confirm_token = ?, token_revoked_at = NULL, updated_at = ? WHERE id = ?`
  ).run(newToken, now, id);

  logParcelEvent(
    id,
    "qr_regenerated",
    auth.user.displayName,
    "Tạo lại mã QR mới (vô hiệu hóa mã QR cũ)"
  );

  const parcel = await getParcelDetail(id, req.url, auth.user.role);
  return NextResponse.json({ parcel });
}
