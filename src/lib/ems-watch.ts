import crypto from "node:crypto";
import { getDb, TRACKING_KEY_SQL } from "./db";
import { generateParcelCode, generateStatusToken, logParcelEvent, normalizeTrackingNumber } from "./parcels";
import { getSettings } from "./settings";
import { shippingDate } from "./shipping-date";
import { saveUploadBuffer } from "./storage";

interface WatchInput {
  trackingNumber: string;
  receipt?: { buffer: Buffer; mime: string };
  onFile?: (name: string) => void;
  senderName?: string;
  recipientName?: string;
  shippingFee?: number | null;
  sentDate?: string | null;
  carrier?: string;
}

// Both bot entry points reserve their message and create the watch in one write transaction.
export function createWatch(input: WatchInput):
  { state: "duplicate" } | { state: "created"; code: string; statusPath: string } {
  const db = getDb();
  if (!db.inTransaction) throw Error("Expected a write transaction");
  const number = normalizeTrackingNumber(input.trackingNumber);
  if (!/^(?=.*\d)[A-Z0-9][A-Z0-9-]{4,38}[A-Z0-9]$/.test(number)) throw Error("Invalid tracking number");
  const existing = db.prepare(`SELECT 1 FROM parcels
    WHERE ${TRACKING_KEY_SQL} <> '' AND ${TRACKING_KEY_SQL} = ?`).get(number);
  if (existing) return { state: "duplicate" };
  const settings = getSettings();
  const id = crypto.randomUUID();
  const code = generateParcelCode();
  const statusToken = generateStatusToken();
  const now = new Date().toISOString();
  // The legacy column is UNIQUE NOT NULL. A non-token sentinel cannot confirm anything.
  db.prepare(`INSERT INTO parcels (
    id,code,title,status,tracking_only,tracking_number,carrier,sent_at,overdue_days,
    confirm_token,status_token,sender_name,sender_unit,recipient_dept,recipient_contact,
    shipping_fee,created_at,updated_at
  ) VALUES (?,?,?,'in_transit',1,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, code, `Vận đơn ${number}`, number, input.carrier || "EMS", shippingDate(input.sentDate) || now,
    settings.defaultOverdueDays, `watch:${id}`, statusToken, input.senderName || "",
    settings.defaultSenderUnit || "Đài DVOR/DME Tuy Hòa", settings.defaultRecipientDept,
    input.recipientName || "", input.shippingFee ?? null, now, now
  );
  logParcelEvent(id, "created", "VOR TUH Bot", input.receipt
    ? "Theo dõi vận đơn từ ảnh đã xác nhận riêng" : "Theo dõi vận đơn từ nhóm Zalo của Đài");
  if (input.receipt) {
    const saved = saveUploadBuffer(input.receipt.buffer, input.receipt.mime);
    input.onFile?.(saved.storageFilename);
    db.prepare(`INSERT INTO attachments(id,parcel_id,kind,storage_filename,original_filename,mime_type,size_bytes,created_at)
      VALUES (?,?,'shipping_receipt',?,?,?,?,?)`).run(crypto.randomUUID(), id, saved.storageFilename,
      `van-don-${number}.${saved.storageFilename.split(".").pop()}`, saved.normalizedMime, saved.sizeBytes, now);
  }
  return { state: "created", code, statusPath: `/s/${statusToken}` };
}
