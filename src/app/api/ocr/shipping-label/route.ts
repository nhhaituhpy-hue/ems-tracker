import { shippingDate } from "@/lib/shipping-date";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { isAllowedImageMime, MAX_UPLOAD_BYTES } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_BASE_URL = "https://gw.cnsvn.com/v1";
const DEFAULT_MODEL = "studio-gemini-3.5-flash-lite";

export interface LabelOcrFields {
  trackingNumber: string;
  carrier: string;
  shippingFee: number | null;
  sentDate: string | null;
  senderName: string;
  senderPhone: string;
  senderAddress: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  notes: string;
}

const EMPTY_FIELDS: LabelOcrFields = {
  trackingNumber: "",
  carrier: "",
  shippingFee: null,
  sentDate: null,
  senderName: "",
  senderPhone: "",
  senderAddress: "",
  recipientName: "",
  recipientPhone: "",
  recipientAddress: "",
  notes: "",
};

const PROMPT = `Bạn là hệ thống OCR nhãn vận chuyển bưu phẩm Việt Nam (EMS / Vietnam Post, Viettel Post, VNPost...).
Hãy đọc kỹ ảnh chụp nhãn/biên lai vận chuyển và trích xuất thông tin in trên đó.
Chỉ trả về DUY NHẤT một object JSON hợp lệ, không giải thích, không markdown, với các khoá sau:
{
  "trackingNumber": "mã vận đơn in trên nhãn (thường dạng EE123456789VN), nếu không thấy để rỗng",
  "carrier": "đơn vị vận chuyển, ví dụ EMS, Vietnam Post, Viettel Post, VNPost, GHTK...",
  "shippingFee": số nguyên VND nếu thấy cước phí/giá cước, nếu không thấy để null,
  "sentDate": "ngày gửi/nhận tại bưu cục dạng YYYY-MM-DD nếu xác định được, nếu không để null",
  "senderName": "tên người gửi",
  "senderPhone": "số điện thoại người gửi",
  "senderAddress": "địa chỉ người gửi",
  "recipientName": "tên người nhận",
  "recipientPhone": "số điện thoại người nhận",
  "recipientAddress": "địa chỉ người nhận (gộp các dòng địa chỉ thành 1 dòng)",
  "notes": "thông tin khác đáng chú ý trên nhãn: dịch vụ, khối lượng, số kiện, ghi chú phát..."
}
Quy tắc:
- Trường nào không đọc được thì để chuỗi rỗng (hoặc null với shippingFee/sentDate). Không bịa dữ liệu.
- Mã vận đơn: giữ nguyên chữ hoa, bỏ khoảng trắng.
- shippingFee: chỉ lấy số, đơn vị VND (nếu ghi 25.000đ thì trả 25000).
- sentDate: chỉ trả khi chắc chắn ngày/tháng/năm, định dạng YYYY-MM-DD.`;

function cleanString(value: unknown, maxLen = 200): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function normalizeTrackingNumber(value: unknown): string {
  const raw = cleanString(value, 60).toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9-]{6,40}$/.test(raw) ? raw : "";
}

function parseFee(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  if (typeof value === "string") {
    const digits = value.replace(/[^\d]/g, "");
    if (digits) {
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n) && n >= 0 && n < 100000000) return n;
    }
  }
  return null;
}

function parseDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const d = m[1].padStart(2, "0");
    const mo = m[2].padStart(2, "0");
    return `${m[3]}-${mo}-${d}`;
  }
  return null;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through: try to find the first {...} block
  }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const apiKey = (process.env.OCR_API_KEY || "").trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Chưa cấu hình OCR (thiếu OCR_API_KEY)." },
      { status: 503 }
    );
  }
  const baseUrl = (process.env.OCR_API_BASE || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = (process.env.OCR_MODEL || DEFAULT_MODEL).trim();

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Không đọc được dữ liệu ảnh." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Thiếu ảnh vận đơn." }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Ảnh vượt quá giới hạn 5 MB." },
      { status: 413 }
    );
  }
  const mime = (file.type || "image/jpeg").toLowerCase();
  if (!isAllowedImageMime(mime)) {
    return NextResponse.json(
      { error: "Định dạng ảnh không được hỗ trợ (chỉ nhận JPG, PNG, WebP, GIF)." },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const dataUrl = `data:${mime};base64,${buffer.toString("base64")}`;

  let content = "";
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: PROMPT },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(50000),
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      return NextResponse.json(
        { error: `Dịch vụ OCR trả lỗi (${res.status}).`, detail },
        { status: 502 }
      );
    }
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    content = payload.choices?.[0]?.message?.content || "";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Không gọi được dịch vụ OCR.", detail: msg.slice(0, 160) },
      { status: 502 }
    );
  }

  const parsed = extractJsonObject(content);
  if (!parsed) {
    return NextResponse.json(
      { error: "OCR không trả về dữ liệu đọc được.", raw: content.slice(0, 300) },
      { status: 502 }
    );
  }

  const sentDate = parseDate(parsed.sentDate);
  const fields: LabelOcrFields = {
    ...EMPTY_FIELDS,
    trackingNumber: normalizeTrackingNumber(parsed.trackingNumber),
    carrier: cleanString(parsed.carrier, 60),
    shippingFee: parseFee(parsed.shippingFee),
    sentDate: shippingDate(sentDate) ? sentDate : null,
    senderName: cleanString(parsed.senderName, 120),
    senderPhone: cleanString(parsed.senderPhone, 40),
    senderAddress: cleanString(parsed.senderAddress, 240),
    recipientName: cleanString(parsed.recipientName, 120),
    recipientPhone: cleanString(parsed.recipientPhone, 40),
    recipientAddress: cleanString(parsed.recipientAddress, 240),
    notes: cleanString(parsed.notes, 300),
  };

  return NextResponse.json(
    { ok: true, model, fields },
    { headers: { "Cache-Control": "no-store" } }
  );
}
