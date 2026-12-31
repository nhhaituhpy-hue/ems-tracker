import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { getDb } from "./db";
import { createWatch } from "./ems-watch";
import { deleteUploadFile } from "./storage";
import { readLabel } from "./label-ocr";
import { downloadPhoto, PhotoError } from "./zalo-private-photo";

type Event = {
  chatType: "GROUP" | "PRIVATE";
  chatId: string;
  senderId: string;
  messageId: string;
} & (
  | { action: "otp" }
  | { action: "verify" | "confirm" | "cancel"; code: string }
  | { action: "photo"; photoUrl: string }
);
type Reply = { text: string } | { silent: true };
const silent = { silent: true } as const;
const minute = 60_000;

function validEvent(raw: unknown, group: string): raw is Event {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const e = raw as Record<string, unknown>;
  if (Object.keys(e).some(k => !["action", "chatType", "chatId", "senderId", "messageId", "photoUrl", "code"].includes(k))) return false;
  for (const id of [e.chatId, e.senderId, e.messageId]) {
    if (typeof id !== "string" || !/^[^\s\p{C}]{1,160}$/u.test(id)) return false;
  }
  if (e.action === "otp") {
    return e.chatType === "GROUP" && e.chatId === group && !("photoUrl" in e || "code" in e);
  }
  if (e.chatType !== "PRIVATE" || e.chatId === group) return false;
  if (e.action === "photo") {
    return !("code" in e) && typeof e.photoUrl === "string" && e.photoUrl.length > 0 && e.photoUrl.length <= 8192;
  }
  if ("photoUrl" in e || typeof e.code !== "string") return false;
  return e.action === "verify" ? /^\d{6}$/.test(e.code) :
    (e.action === "confirm" || e.action === "cancel") && /^[0-9a-f]{6}$/i.test(e.code);
}

function fingerprint(...parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function proof(id: string, code: string) {
  return createHmac("sha256", process.env.ZALO_EMS_API_KEY!.trim()).update(id + code).digest("hex");
}

const restart = "Trong nhóm Đài, gửi @Bot Auto TUH ems otp để lấy mã mới.";

function matches(id: string, code: string, expected?: string) {
  return !!expected && expected.length === 64 &&
    timingSafeEqual(Buffer.from(proof(id, code)), Buffer.from(expected));
}

// Rolling limits survive restarts, OTP replacement and private chat changes.
function allow(id: string, bucket: string, now: number, limit: number, cooldown = 0) {
  const db = getDb();
  const key = fingerprint(id, bucket);
  const history = db.prepare(`SELECT payload FROM zalo_ems_private
    WHERE id=? AND kind='limit' AND expires>?`).pluck().get(key, now) as string | undefined;
  const timestamps: number[] = history ? JSON.parse(history) : [];
  const recent = timestamps.filter(t => t > now - 15 * minute);
  if (recent.length >= limit || (recent.length && recent[recent.length - 1] > now - cooldown)) return false;
  recent.push(now);
  db.prepare(`INSERT OR REPLACE INTO zalo_ems_private(id,kind,payload,expires)
    VALUES (?, 'limit', ?, ?)`).run(key, JSON.stringify(recent), now + 15 * minute);
  return true;
}

export async function handlePrivateEvent(raw: unknown): Promise<Reply> {
  const group = process.env.ZALO_EMS_GROUP_ID?.trim();
  if (!group || !validEvent(raw, group)) return silent;
  const db = getDb();
  const id = fingerprint(group, raw.senderId);
  const chat = fingerprint(id, raw.chatId);
  let savedFile: string | undefined;
  const retry = { text: "Chưa thể xử lý yêu cầu. Vui lòng thử lại." };
  const processEvent = db.transaction((): Reply | { ticket: string; url: string } => {
    const event = fingerprint(raw.chatId, raw.messageId);
    const claim = db.prepare(`INSERT INTO zalo_ems_receipts(event_id) VALUES (?)
      ON CONFLICT(event_id) DO NOTHING`).run(event);
    if (!claim.changes) return silent;
    const now = Date.now();
    if (raw.action === "otp") {
      if (!allow(id, "issue", now, 5, minute)) return silent;
      const code = String(randomInt(100000, 1000000));
      db.prepare(`INSERT OR REPLACE INTO zalo_ems_private(id,kind,payload,expires)
        VALUES (?, 'otp', ?, ?)`).run(id, proof(id, code), now + 5 * minute);
      return { text: `Mã chỉ dành cho người vừa yêu cầu. Nhắn riêng cho bot: ems ${code} (hiệu lực 5 phút). Không gửi ảnh vào nhóm.` };
    }
    const state = db.prepare(`SELECT kind,payload FROM zalo_ems_private WHERE id=? AND expires>?`)
      .get(id, now) as { kind: string; payload: string } | undefined;
    if (raw.action === "verify") {
      if (!allow(id, "verify", now, 5)) return { text: "Đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút." };
      if (state?.kind !== "otp" || !matches(id, raw.code, state.payload)) {
        return { text: `Mã không đúng hoặc đã hết hạn. ${restart}` };
      }
      db.prepare(`UPDATE zalo_ems_private SET kind='grant',payload=?,expires=? WHERE id=?`)
        .run(chat, now + 15 * minute, id);
      return { text: "Đã xác minh. Gửi 1 ảnh vận đơn vào cuộc trò chuyện riêng này trong 15 phút." };
    }
    if (raw.action === "photo" && state?.kind === "grant" && state.payload === chat) {
      // Spend the grant before doing any network I/O, including on failed downloads.
      db.prepare(`UPDATE zalo_ems_private SET kind='processing',payload=?,expires=? WHERE id=?`)
        .run(event, now + 70_000, id);
      return { ticket: event, url: raw.photoUrl };
    }
    if (raw.action === "photo") return { text: restart };
    if (state?.kind !== "proposal" || !allow(id, "decision", now, 5)) {
      return { text: `Yêu cầu không còn hiệu lực. ${restart}` };
    }
    const proposal = JSON.parse(state.payload);
    if (!matches(chat, raw.code.toUpperCase(), proposal.proof)) {
      return { text: "Mã không đúng. Kiểm tra lại tin nhắn xem trước." };
    }
    if (raw.action === "cancel") {
      db.prepare("DELETE FROM zalo_ems_private WHERE id=?").run(id);
      return { text: "Đã hủy và xóa ảnh. Chưa tạo theo dõi." };
    }
    // Nested transaction = savepoint. Keep the message claim even on a failed
    // insert so a retry must come from a new, explicit confirmation.
    try {
      const watch = db.transaction(() => {
        const image = db.prepare("DELETE FROM zalo_ems_private WHERE id=? RETURNING image").pluck().get(id);
        if (!Buffer.isBuffer(image)) throw new Error("Missing proposal image");
        return createWatch({
          ...proposal.label,
          receipt: { buffer: image, mime: proposal.mime },
          onFile: name => { savedFile = name; },
        });
      })();
      return watch.state === "duplicate"
        ? { text: "Mã vận đơn đã có trong hệ thống. Không tạo thêm." }
        : { text: `Đã tạo theo dõi vận đơn ${proposal.label.trackingNumber}.` };
    } catch {
      if (savedFile) deleteUploadFile(savedFile);
      return retry;
    }
  });
  try {
    const result = processEvent.immediate();
    if (!("ticket" in result)) return result;
    return stagePhoto(id, chat, result.ticket, result.url);
  } catch {
    if (savedFile) deleteUploadFile(savedFile);
    return raw.chatType === "GROUP" ? silent : retry;
  }
}

async function stagePhoto(id: string, chat: string, ticket: string, url: string): Promise<Reply> {
  let stage = "download";
  try {
    const { buffer, mime } = await downloadPhoto(url);
    stage = "ocr";
    const { fields } = await readLabel(buffer, mime);
    stage = "preview";
    const { trackingNumber, sentDate, senderName, recipientName, carrier } = fields;
    if (!/^(?=.*\d)[A-Z0-9][A-Z0-9-]{4,38}[A-Z0-9]$/.test(trackingNumber)) {
      return { text: `Không đọc được mã vận đơn. ${restart}` };
    }
    const shippingFee = fields.shippingFee !== null && fields.shippingFee < 100_000_000 ? fields.shippingFee : null;
    const code = randomInt(0x1000000).toString(16).padStart(6, "0").toUpperCase();
    const payload = JSON.stringify({
      proof: proof(chat, code), mime,
      label: { trackingNumber, sentDate, shippingFee, senderName, recipientName, carrier },
    });
    // A new OTP may have replaced this request while OCR was in flight.
    const now = Date.now();
    const stored = getDb().prepare(`UPDATE zalo_ems_private SET kind='proposal',payload=?,image=?,expires=?
      WHERE id=? AND kind='processing' AND payload=? AND expires>?`)
      .run(payload, buffer, now + 10 * minute, id, ticket, now);
    if (!stored.changes) return silent;
    const preview = [`Mã vận đơn: ${trackingNumber}`];
    if (sentDate) preview.push(`Ngày gửi: ${sentDate.split("-").reverse().join("-")}`);
    if (shippingFee !== null) preview.push(`Cước: ${shippingFee.toLocaleString("vi-VN")} đ`);
    preview.push("Khi xác nhận, ảnh được lưu trong EMS Tracker. Bot sẽ báo mã vận đơn lên nhóm Đài khi giao thành công, không gửi ảnh.");
    preview.push(`Kiểm tra trước khi tạo theo dõi. Trong 10 phút, nhắn riêng: xác nhận ${code} hoặc hủy ${code}`);
    return { text: preview.join("\n") };
  } catch (error) {
    let reason = "Không thể tạo bản xem trước (PREVIEW-FAIL).";
    if (stage === "download") {
      reason = error instanceof PhotoError ? error.message :
        error instanceof Error && error.name === "TimeoutError" ? "Tải ảnh Zalo quá thời gian (CDN-TIME)." :
        "Không kết nối được với máy chủ ảnh Zalo (CDN-FETCH).";
    } else if (stage === "ocr") {
      reason = "Đã tải ảnh nhưng dịch vụ đọc vận đơn không trả kết quả hợp lệ (OCR-FAIL).";
    }
    return { text: `${reason} ${restart}` };
  } finally {
    // Never clear a newer OTP, another upload, or the completed preview.
    getDb().prepare("DELETE FROM zalo_ems_private WHERE id=? AND kind='processing' AND payload=?").run(id, ticket);
  }
}
