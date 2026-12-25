import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  createSession,
  hasAnyUser,
  hashPassword,
  mapUserRow,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import type { UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (hasAnyUser()) {
    return NextResponse.json(
      { error: "Hệ thống đã được khởi tạo tài khoản quản trị." },
      { status: 403 }
    );
  }

  let body: {
    username?: string;
    displayName?: string;
    unit?: string;
    email?: string;
    password?: string;
    setupSecret?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const requiredSecret = process.env.SETUP_SECRET?.trim();
  if (requiredSecret) {
    const provided = (body.setupSecret || "").trim();
    if (!provided || provided !== requiredSecret) {
      return NextResponse.json(
        { error: "Mã bảo mật khởi tạo (SETUP_SECRET) không đúng." },
        { status: 403 }
      );
    }
  }

  const username = (body.username || "").trim().toLowerCase();
  const displayName = (body.displayName || "").trim();
  const unit = (body.unit || "").trim();
  const email = (body.email || "").trim();
  const password = body.password || "";

  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    return NextResponse.json(
      {
        error:
          "Tên đăng nhập gồm 3–40 ký tự chữ thường, số hoặc dấu chấm/gạch ngang.",
      },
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
  const now = new Date().toISOString();
  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(password);

  // Double-check atomically inside a transaction so concurrent requests cannot create two admins
  try {
    const createTx = db.transaction(() => {
      const existing = db
        .prepare("SELECT COUNT(*) as count FROM users")
        .get() as { count: number };
      if (existing.count > 0) {
        throw new Error("ALREADY_INITIALIZED");
      }
      db.prepare(
        `INSERT INTO users (id, username, display_name, unit, email, password_hash, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'admin', 1, ?, ?)`
      ).run(userId, username, displayName, unit, email, passwordHash, now, now);
    });
    createTx();
  } catch (err) {
    if (err instanceof Error && err.message === "ALREADY_INITIALIZED") {
      return NextResponse.json(
        { error: "Hệ thống đã được khởi tạo tài khoản quản trị." },
        { status: 403 }
      );
    }
    throw err;
  }

  const user = mapUserRow({
    id: userId,
    username,
    display_name: displayName,
    unit,
    email,
    role: "admin" as UserRole,
    is_active: 1,
    created_at: now,
    updated_at: now,
  });

  const sessionToken = createSession(userId, req.headers.get("user-agent") || "");
  const res = NextResponse.json({ user }, { status: 201 });
  attachSessionCookie(res, sessionToken, req);
  return res;
}
