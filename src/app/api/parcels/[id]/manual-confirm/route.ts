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
  let body: {
    confirmedByName?: string;
    confirmedByDept?: string;
    checkedItemIds?: string[];
    note?: string;
    notifyWebhook?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const confirmedByName = (body.confirmedByName || "").trim();
  const confirmedByDept = (body.confirmedByDept || "").trim();
  const note = (body.note || "").trim();

  if (!confirmedByName) {
    return NextResponse.json(
      { error: "Vui lòng nhập tên người xác nhận nhận hồ sơ." },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare(
      "SELECT id, status, tracking_only, recipient_dept, created_by, sender_unit FROM parcels WHERE id = ?"
    )
    .get(id) as
    | {
        id: string;
        status: string;
        tracking_only: number;
        recipient_dept: string;
        created_by: string | null;
        sender_unit: string;
      }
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
  if (row.tracking_only) {
    return NextResponse.json({ error: "Cần nâng cấp thành hồ sơ trước khi xác nhận." }, { status: 409 });
  }
  if (row.status !== "draft" && row.status !== "in_transit") {
    return NextResponse.json(
      { error: "Bưu kiện này đã được xác nhận hoặc đã hủy." },
      { status: 409 }
    );
  }

  const items = db
    .prepare("SELECT id FROM parcel_items WHERE parcel_id = ?")
    .all(id) as Array<{ id: string }>;
  const validItemIds = new Set(items.map((i) => i.id));
  const checkedSet = new Set(
    Array.isArray(body.checkedItemIds)
      ? body.checkedItemIds.filter((itemId) => validItemIds.has(itemId))
      : items.map((i) => i.id)
  );

  const isComplete = checkedSet.size === items.length;
  const nextStatus = isComplete ? "confirmed" : "partial";
  if (!isComplete && !note) {
    return NextResponse.json(
      { error: "Khi xác nhận nhận thiếu, vui lòng nhập ghi chú lý do." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `UPDATE parcels
         SET status = ?,
             token_revoked_at = ?,
             confirmed_at = ?,
             confirmed_by_name = ?,
             confirmed_by_dept = ?,
             confirm_method = 'manual',
             confirm_note = ?,
             updated_at = ?
         WHERE id = ? AND status IN ('draft', 'in_transit')`
      )
      .run(
        nextStatus,
        now,
        now,
        confirmedByName,
        confirmedByDept || row.recipient_dept,
        note,
        now,
        id
      );

    if (info.changes === 0) {
      throw new Error("CONFLICT");
    }

    const updateItem = db.prepare(
      "UPDATE parcel_items SET is_checked = ? WHERE id = ? AND parcel_id = ?"
    );
    for (const item of items) {
      updateItem.run(checkedSet.has(item.id) ? 1 : 0, item.id, id);
    }
  });

  try {
    tx();
  } catch (err) {
    if (err instanceof Error && err.message === "CONFLICT") {
      return NextResponse.json(
        { error: "Bưu kiện đã được xử lý trước đó." },
        { status: 409 }
      );
    }
    throw err;
  }

  logParcelEvent(
    id,
    "confirmed_manual",
    auth.user.displayName,
    isComplete
      ? `Xác nhận thủ công ĐÃ NHẬN ĐỦ (người nhận: ${confirmedByName})`
      : `Xác nhận thủ công NHẬN THIẾU ${checkedSet.size}/${items.length} mục (người nhận: ${confirmedByName})`,
    { note, checkedCount: checkedSet.size, totalCount: items.length }
  );

  if (body.notifyWebhook !== false) {
    try {
      await dispatchWebhook(
        isComplete ? "parcel.confirmed" : "parcel.confirmed_partial",
        id,
        { requestUrl: req.url }
      );
    } catch {
      // ignore
    }
  }

  const parcel = await getParcelDetail(id, req.url, auth.user.role);
  return NextResponse.json({ parcel });
}
