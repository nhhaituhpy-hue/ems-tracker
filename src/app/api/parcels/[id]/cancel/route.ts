import { NextRequest, NextResponse } from "next/server";
import { canAccessParcel, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getParcelDetail, logParcelEvent } from "@/lib/parcels";
import { dispatchWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  let note = "";
  try {
    const body = await req.json();
    note = typeof body.note === "string" ? body.note.trim() : "";
  } catch {
    // empty body allowed
  }

  const db = getDb();
  const row = db
    .prepare("SELECT id, status, created_by, sender_unit FROM parcels WHERE id = ?")
    .get(id) as
    | { id: string; status: string; created_by: string | null; sender_unit: string }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "Không tìm thấy bưu kiện" }, { status: 404 });
  }
  if (!canAccessParcel(auth.user, row)) {
    return NextResponse.json(
      { error: "Bạn không có quyền thao tác trên bưu kiện này." },
      { status: 403 }
    );
  }
  if (row.status === "cancelled") {
    return NextResponse.json({ error: "Bưu kiện đã được hủy trước đó." }, { status: 400 });
  }
  if (row.status === "confirmed" || row.status === "partial") {
    return NextResponse.json(
      { error: "Không thể hủy bưu kiện đã được xác nhận." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE parcels
     SET status = 'cancelled', token_revoked_at = ?, confirm_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(now, note, now, id);

  logParcelEvent(
    id,
    "cancelled",
    auth.user.displayName,
    note ? `Đã hủy bưu kiện: ${note}` : "Đã hủy bưu kiện"
  );

  try {
    await dispatchWebhook("parcel.cancelled", id, { requestUrl: req.url });
  } catch {
    // ignore
  }

  const parcel = await getParcelDetail(id, req.url, auth.user.role);
  return NextResponse.json({ parcel });
}
