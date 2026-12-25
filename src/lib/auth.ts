import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "./db";
import type { PublicUser, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "ems_session";
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(hashHex, "hex");
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function hasAnyUser(): boolean {
  const db = getDb();
  const row = db.prepare("SELECT COUNT(*) as count FROM users").get() as {
    count: number;
  };
  return row.count > 0;
}

export function isHttpsRequest(req: NextRequest | Request): boolean {
  const forwarded = req.headers.get("x-forwarded-proto");
  if (forwarded) {
    return forwarded.split(",")[0].trim().toLowerCase() === "https";
  }
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function attachSessionCookie(
  res: NextResponse,
  rawToken: string,
  req: NextRequest | Request
): void {
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isHttpsRequest(req),
    maxAge: Math.floor(SESSION_DURATION_MS / 1000),
  });
}

export function clearSessionCookie(
  res: NextResponse,
  req: NextRequest | Request
): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isHttpsRequest(req),
    maxAge: 0,
  });
}

export function createSession(userId: string, userAgent = ""): string {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DURATION_MS).toISOString();

  // Opportunistically purge expired sessions
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(
    now.toISOString()
  );

  db.prepare(
    `INSERT INTO sessions (id, user_id, expires_at, created_at, user_agent)
     VALUES (?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, expiresAt, now.toISOString(), userAgent.slice(0, 300));

  return rawToken;
}

export function destroySessionByToken(rawToken: string | undefined): void {
  if (!rawToken) return;
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  db.prepare("DELETE FROM sessions WHERE id = ?").run(tokenHash);
}

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Quản trị viên",
  office: "Đội Tổng hợp",
  staff: "Nhân viên (Đài)",
};

export function canViewAllParcels(user: PublicUser): boolean {
  return user.role === "admin" || user.role === "office";
}

export function canAccessParcel(
  user: PublicUser,
  parcel: {
    created_by?: string | null;
    createdBy?: string | null;
    sender_unit?: string | null;
    senderUnit?: string | null;
  }
): boolean {
  if (canViewAllParcels(user)) return true;
  const ownerId = parcel.created_by ?? parcel.createdBy ?? null;
  if (ownerId && ownerId === user.id) return true;
  const userUnit = (user.unit || "").trim().toLowerCase();
  const parcelUnit = (parcel.sender_unit ?? parcel.senderUnit ?? "").trim().toLowerCase();
  if (userUnit && parcelUnit && userUnit === parcelUnit) return true;
  return false;
}

interface SessionUserRow {
  id: string;
  username: string;
  display_name: string;
  unit: string;
  email: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export function mapUserRow(row: {
  id: string;
  username: string;
  display_name: string;
  unit?: string;
  email: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  updated_at: string;
}): PublicUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    unit: row.unit || "",
    email: row.email,
    role: row.role,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getUserBySessionToken(
  rawToken: string | undefined
): PublicUser | null {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.unit, u.email, u.role, u.is_active,
              u.created_at, u.updated_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(tokenHash) as SessionUserRow | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(tokenHash);
    return null;
  }
  if (row.is_active !== 1) {
    return null;
  }
  return mapUserRow(row);
}

export async function getCurrentUser(): Promise<PublicUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getUserBySessionToken(rawToken);
}

export function getRequestUser(req: NextRequest): PublicUser | null {
  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return getUserBySessionToken(rawToken);
}

export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  destroySessionByToken(rawToken);
}

export function requireUser(
  req: NextRequest
): { user: PublicUser; response?: undefined } | { user?: undefined; response: NextResponse } {
  const user = getRequestUser(req);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: "Chưa đăng nhập hoặc phiên đã hết hạn" },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export function requireAdmin(
  req: NextRequest
): { user: PublicUser; response?: undefined } | { user?: undefined; response: NextResponse } {
  const auth = requireUser(req);
  if (auth.response) return auth;
  if (auth.user.role !== "admin") {
    return {
      response: NextResponse.json(
        { error: "Bạn không có quyền quản trị để thực hiện thao tác này" },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function getClientIp(req: NextRequest | Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim().slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  return "unknown";
}
