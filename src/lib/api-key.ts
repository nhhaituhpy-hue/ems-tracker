import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

/** Validates the X-Api-Key header against an env variable (constant-time compare). */
export function requireApiKey(req: NextRequest, envVar: string): NextResponse | null {
  const expected = (process.env[envVar] || "").trim();
  if (!expected) {
    return NextResponse.json(
      { error: "Tích hợp chưa được cấu hình." },
      { status: 503 }
    );
  }
  const provided = (req.headers.get("x-api-key") || "").trim();
  if (!provided) {
    return NextResponse.json({ error: "Thiếu X-Api-Key." }, { status: 401 });
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Sai X-Api-Key." }, { status: 401 });
  }
  return null;
}
