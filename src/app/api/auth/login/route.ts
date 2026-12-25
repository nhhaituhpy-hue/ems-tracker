import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  createSession,
  getClientIp,
  hasAnyUser,
  mapUserRow,
  verifyPassword,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import type { UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`login:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Bạn thử đăng nhập quá nhiều lần. Vui lòng đợi ${rl.retryAfterSec} giây.`,
      },
      { status: 429 }
    );
  }

  if (!hasAnyUser()) {
    return NextResponse.json(
      { error: "Hệ thống chưa được khởi tạo. Vui lòng mở trang /setup trước." },
      { status: 400 }
    );
  }

  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const username = (body.username || "").trim().toLowerCase();
  const password = body.password || "";
  if (!username || !password) {
    return NextResponse.json(
      { error: "Vui lòng nhập tên đăng nhập và mật khẩu." },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, username, display_name, unit, email, password_hash, role, is_active, created_at, updated_at
       FROM users
       WHERE username = ?`
    )
    .get(username) as
    | {
        id: string;
        username: string;
        display_name: string;
        unit: string;
        email: string;
        password_hash: string;
        role: UserRole;
        is_active: number;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    return NextResponse.json(
      { error: "Tên đăng nhập hoặc mật khẩu không chính xác." },
      { status: 401 }
    );
  }

  if (row.is_active !== 1) {
    return NextResponse.json(
      { error: "Tài khoản này đã bị tạm khóa." },
      { status: 403 }
    );
  }

  const sessionToken = createSession(row.id, req.headers.get("user-agent") || "");
  const res = NextResponse.json({ user: mapUserRow(row) });
  attachSessionCookie(res, sessionToken, req);
  return res;
}
