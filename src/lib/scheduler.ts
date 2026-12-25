import { getDb } from "./db";
import { isParcelOverdue, logParcelEvent } from "./parcels";
import { getSettings } from "./settings";
import { dispatchWebhook } from "./webhook";

export async function checkAndNotifyOverdueParcels(requestUrl?: string): Promise<{
  checked: number;
  notified: number;
  parcelCodes: string[];
}> {
  const db = getDb();
  const settings = getSettings();

  const candidates = db
    .prepare(
      `SELECT id, code, status, sent_at, overdue_days
       FROM parcels
       WHERE status = 'in_transit'
         AND sent_at IS NOT NULL
         AND overdue_notified_at IS NULL`
    )
    .all() as Array<{
    id: string;
    code: string;
    status: "in_transit";
    sent_at: string;
    overdue_days: number;
  }>;

  const markStmt = db.prepare(
    `UPDATE parcels
     SET overdue_notified_at = ?, updated_at = ?
     WHERE id = ? AND status = 'in_transit' AND overdue_notified_at IS NULL`
  );

  const notifiedCodes: string[] = [];
  const now = new Date();
  const nowIso = now.toISOString();

  for (const parcel of candidates) {
    const check = isParcelOverdue(parcel, settings.overdueBusinessDaysOnly, now);
    if (!check.isOverdue) continue;

    const info = markStmt.run(nowIso, nowIso, parcel.id);
    if (info.changes === 0) continue;

    notifiedCodes.push(parcel.code);
    logParcelEvent(
      parcel.id,
      "overdue_notified",
      "Hệ thống",
      `Cảnh báo quá hạn: đã gửi ${check.elapsedDays} ngày (ngưỡng ${parcel.overdue_days} ngày) chưa nhận xác nhận`,
      { elapsedDays: check.elapsedDays, overdueDays: parcel.overdue_days }
    );

    try {
      await dispatchWebhook("parcel.overdue", parcel.id, { requestUrl });
    } catch {
      // Do not fail batch on webhook network errors
    }
  }

  return {
    checked: candidates.length,
    notified: notifiedCodes.length,
    parcelCodes: notifiedCodes,
  };
}
