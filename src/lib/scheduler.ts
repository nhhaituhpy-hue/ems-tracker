import { getDb } from "./db";
import { isParcelOverdue } from "./parcels";
import { getSettings } from "./settings";
import { dispatchWebhook } from "./webhook";

export async function checkAndNotifyOverdueParcels(requestUrl?: string): Promise<{
  checked: number;
  notified: number;
  failed: number;
  parcelCodes: string[];
}> {
  const db = getDb();
  db.prepare("DELETE FROM zalo_ems_private WHERE expires <= ?").run(Date.now());
  const settings = getSettings();

  const candidates = db
    .prepare(
      `SELECT id, code, status, sent_at, overdue_days
       FROM parcels
       WHERE tracking_only = 0 AND status = 'in_transit'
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

  const notifiedCodes: string[] = [];
  let failed = 0;
  for (const parcel of candidates) {
    if (!isParcelOverdue(parcel, settings.overdueBusinessDaysOnly).isOverdue) continue;
    const delivery = await dispatchWebhook("parcel.overdue", parcel.id, { requestUrl });
    if (delivery?.status === "success") notifiedCodes.push(parcel.code);
    if (delivery?.status === "failed") failed++;
  }
  return {
    checked: candidates.length,
    notified: notifiedCodes.length,
    parcelCodes: notifiedCodes,
    failed,
  };
}
