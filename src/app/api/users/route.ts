import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { hashPassword, mapUserRow, requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import type { UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, username, display_name, unit, email, role, is_active, created_at, updated_at
       FROM users
       ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    username: string;
    display_name: string;
    unit: string;
    email: string;
    role: UserRole;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>;

  return NextResponse.json({ users: rows.map(mapUserRow) });
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  let body: {
    username?: string;
    displayName?: string;
    unit?: string;
    email?: string;
    password?: string;
    role?: UserRole;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const username = (body.username || "").trim().toLowerCase();
  const displayName = (body.displayName || "").trim();
  const unit = (body.unit || "").trim();
  const email = (body.email || "").trim();
  const password = body.password || "";
  const role: UserRole =
    body.role === "admin" || body.role === "office" ? body.role : "staff";

  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    return NextResponse.json(
      { error: "Tên đăng nhập gồm 3–40 ký tự chữ thường, số, dấu chấm hoặc gạch." },
      { status: 400 }
    );
  }
  if (displayName.length < 2) {
    return NextResponse.json(
      { error: "Vui lòng nhập họ tên hiển thị." },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Mật khẩu phải có ít nhất 8 ký tự." },
      { status: 400 }
    );
  }

  const db = getDb();
  const exists = db
    .prepare("SELECT id FROM users WHERE username = ?")
    .get(username);
  if (exists) {
    return NextResponse.json(
      { error: "Tên đăng nhập đã tồn tại." },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, username, display_name, unit, email, password_hash, role, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, username, displayName, unit, email, hashPassword(password), role, now, now);

  return NextResponse.json(
    {
      user: mapUserRow({
        id,
        username,
        display_name: displayName,
        unit,
        email,
        role,
        is_active: 1,
        created_at: now,
        updated_at: now,
      }),
    },
    { status: 201 }
  );
}
