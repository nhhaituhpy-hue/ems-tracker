import { NextRequest, NextResponse } from "next/server";
import { hashPassword, mapUserRow, requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import type { UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  let body: {
    displayName?: string;
    unit?: string;
    email?: string;
    role?: UserRole;
    isActive?: boolean;
    newPassword?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const db = getDb();
  const current = db
    .prepare(
      `SELECT id, username, display_name, unit, email, role, is_active, created_at, updated_at
       FROM users WHERE id = ?`
    )
    .get(id) as
    | {
        id: string;
        username: string;
        display_name: string;
        unit: string;
        email: string;
        role: UserRole;
        is_active: number;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!current) {
    return NextResponse.json({ error: "Không tìm thấy người dùng" }, { status: 404 });
  }

  const nextRole: UserRole =
    body.role === "admin" || body.role === "office" || body.role === "staff"
      ? body.role
      : current.role;
  const nextActive =
    typeof body.isActive === "boolean" ? (body.isActive ? 1 : 0) : current.is_active;

  // Prevent removing or locking the last active admin
  if (current.role === "admin" && current.is_active === 1) {
    const losingAdminPrivilege = nextRole !== "admin" || nextActive !== 1;
    if (losingAdminPrivilege) {
      const adminCount = db
        .prepare(
          "SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND is_active = 1"
        )
        .get() as { count: number };
      if (adminCount.count <= 1) {
        return NextResponse.json(
          { error: "Không thể khóa hoặc hạ quyền tài khoản Admin cuối cùng." },
          { status: 400 }
        );
      }
    }
  }

  const nextDisplayName =
    typeof body.displayName === "string" && body.displayName.trim().length >= 2
      ? body.displayName.trim()
      : current.display_name;
  const nextUnit =
    typeof body.unit === "string" ? body.unit.trim() : current.unit;
  const nextEmail =
    typeof body.email === "string" ? body.email.trim() : current.email;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE users
     SET display_name = ?, unit = ?, email = ?, role = ?, is_active = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextDisplayName, nextUnit, nextEmail, nextRole, nextActive, now, id);

  if (typeof body.newPassword === "string" && body.newPassword.length > 0) {
    if (body.newPassword.length < 8) {
      return NextResponse.json(
        { error: "Mật khẩu mới phải có ít nhất 8 ký tự." },
        { status: 400 }
      );
    }
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(
      hashPassword(body.newPassword),
      now,
      id
    );
  }

  if (nextActive === 0) {
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
  }

  return NextResponse.json({
    user: mapUserRow({
      id: current.id,
      username: current.username,
      display_name: nextDisplayName,
      unit: nextUnit,
      email: nextEmail,
      role: nextRole,
      is_active: nextActive,
      created_at: current.created_at,
      updated_at: now,
    }),
  });
}
