import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatSenderDisplay } from "@/lib/format";
import { buildTrackingUrl, isParcelOverdue } from "@/lib/parcels";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import type {
  ConfirmMethod,
  ParcelStatus,
  PublicStatusResponse,
} from "@/lib/types";

export const dynamic = "force-dynamic";

interface ParcelStatusRow {
  id: string;
  code: string;
  title: string;
  sender_name: string;
  sender_unit: string;
  recipient_dept: string;
  tracking_only: number;
  tracking_milestone: string;
  tracking_number: string;
  carrier: string;
  sent_at: string | null;
  status: ParcelStatus;
  overdue_days: number;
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
  const rl = checkRateLimit(`public-status-read:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Quá nhiều lượt truy cập, vui lòng thử lại sau ít phút." },
      { status: 429 }
    );
  }

  const { token } = await context.params;
  if (!token || token.length < 16) {
    return NextResponse.json(
      { error: "Liên kết trạng thái không hợp lệ." },
      { status: 404 }
    );
  }

  const db = getDb();
  const parcel = db
    .prepare(
      `SELECT id, code, title, sender_name, sender_unit, recipient_dept,
              tracking_only, tracking_milestone, tracking_number, carrier, sent_at, status, overdue_days,
              confirmed_at, confirmed_by_name, confirmed_by_dept,
              confirm_method, created_at
       FROM parcels
       WHERE status_token = ?`
    )
    .get(token) as ParcelStatusRow | undefined;

  if (!parcel) {
    return NextResponse.json(
      { error: "Không tìm thấy bưu kiện tương ứng với liên kết này." },
      { status: 404 }
    );
  }

  const items = db
    .prepare(
      `SELECT title, quantity, is_checked
       FROM parcel_items
       WHERE parcel_id = ?
       ORDER BY sort_order ASC, rowid ASC`
    )
    .all(parcel.id) as Array<{
    title: string;
    quantity: number;
    is_checked: number;
  }>;

  const settings = getSettings();
  const overdue = isParcelOverdue(parcel, settings.overdueBusinessDaysOnly);

  const resp: PublicStatusResponse = {
    code: parcel.code,
    title: parcel.title,
    status: parcel.status,
    trackingOnly: !!parcel.tracking_only,
    trackingMilestone: parcel.tracking_milestone,
    isOverdue: overdue.isOverdue,
    elapsedDays: overdue.elapsedDays,
    overdueDays: parcel.tracking_only ? 0 : parcel.overdue_days,
    senderDisplay: parcel.tracking_only ? "" : formatSenderDisplay(parcel.sender_name, parcel.sender_unit),
    recipientDept: parcel.tracking_only ? "" : parcel.recipient_dept,
    trackingNumber: parcel.tracking_number,
    carrier: parcel.tracking_only ? "" : parcel.carrier,
    trackingUrl: buildTrackingUrl(parcel.tracking_number, parcel.carrier),
    sentAt: parcel.sent_at,
    confirmedAt: parcel.confirmed_at,
    confirmedByName: parcel.confirmed_by_name,
    confirmedByDept: parcel.confirmed_by_dept,
    confirmMethod: parcel.confirm_method,
    createdAt: parcel.created_at,
    totalCount: items.length,
    checkedCount: items.filter((it) => it.is_checked === 1).length,
    items: items.map((it) => ({
      title: it.title,
      quantity: it.quantity,
      isChecked: it.is_checked === 1,
    })),
  };

  return NextResponse.json(resp, {
    headers: { "Cache-Control": "no-store" },
  });
}
