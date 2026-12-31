import { readLabel } from "@/lib/label-ocr";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { isAllowedImageMime, MAX_UPLOAD_BYTES } from "@/lib/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
  try {
    const result = await readLabel(buffer, mime);
    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "Không đọc được dữ liệu từ dịch vụ OCR." }, { status: 502 });
  }
}
