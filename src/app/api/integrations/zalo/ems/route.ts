import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireApiKey } from "@/lib/api-key";
import { getDb, TRACKING_KEY_SQL } from "@/lib/db";
import {
  generateConfirmToken,
  generateParcelCode,
  generateStatusToken,
  logParcelEvent,
} from "@/lib/parcels";
import { getSettings } from "@/lib/settings";
import { enqueueNotification } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = requireApiKey(req, "ZALO_EMS_API_KEY");
  if (denied) return denied;
  const group = process.env.ZALO_EMS_GROUP_ID?.trim();
  const input = await req.json().catch(() => null);
  if (!group || input?.groupId !== group) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { messageId, trackingNumber } = input;
  if (
    typeof messageId !== "string" || !/^\S{1,160}$/.test(messageId) ||
    typeof trackingNumber !== "string" ||
    !/^(?=.*\d)[a-zA-Z0-9][a-zA-Z0-9-]{4,38}[a-zA-Z0-9]$/.test(trackingNumber)
  ) {
    return NextResponse.json({ error: "Invalid EMS command" }, { status: 400 });
  }
  const number = trackingNumber.toUpperCase();
  const db = getDb();
  const result = db.transaction(() => {
    const event = crypto.createHash("sha256").update(JSON.stringify([group, messageId])).digest("hex");
    const claim = db.prepare(`INSERT INTO zalo_ems_receipts(event_id) VALUES (?)
      ON CONFLICT(event_id) DO NOTHING`).run(event);
    if (!claim.changes) return { state: "replayed" };
    const existing = db.prepare(`SELECT 1 FROM parcels
      WHERE ${TRACKING_KEY_SQL} <> '' AND ${TRACKING_KEY_SQL} = ?`).get(number);
    if (existing) return { state: "duplicate" };
    const settings = getSettings();
    const id = crypto.randomUUID();
    const code = generateParcelCode();
    const title = `Hồ sơ EMS ${number}`;
    const statusToken = generateStatusToken();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO parcels (
      id,code,title,status,tracking_number,carrier,sent_at,overdue_days,
      confirm_token,status_token,sender_name,sender_unit,recipient_dept,created_at,updated_at
    ) VALUES (?,?,?,'in_transit',?,'EMS',?,?,?,?,?,?,?,?,?)`).run(
      id, code, title, number, now, settings.defaultOverdueDays,
      generateConfirmToken(), statusToken, settings.defaultSenderName,
      settings.defaultSenderUnit || "Đài DVOR/DME Tuy Hòa", settings.defaultRecipientDept, now, now
    );
    db.prepare("INSERT INTO parcel_items(id,parcel_id,title) VALUES (?,?,?)")
      .run(crypto.randomUUID(), id, `Bưu kiện theo vận đơn ${number}`);
    logParcelEvent(id, "created", "VOR TUH Bot", "Tạo hồ sơ từ nhóm Zalo của Đài");
    logParcelEvent(id, "shipped", "VOR TUH Bot", `Cập nhật mã vận đơn ${number}`);
    // The existing outbox handles any optional creation/shipment notifications.
    enqueueNotification("parcel.created", id);
    enqueueNotification("parcel.shipped", id);
    return { state: "created", code, statusPath: `/s/${statusToken}` };
  }).immediate();
  const status = result.state === "created" ? 201 : result.state === "duplicate" ? 409 : 200;
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}
