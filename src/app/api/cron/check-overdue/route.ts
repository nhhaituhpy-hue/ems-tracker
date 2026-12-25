import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { checkAndNotifyOverdueParcels } from "@/lib/scheduler";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  const user = getRequestUser(req);
  const isAdmin = user?.role === "admin";

  if (!isAdmin) {
    const authHeader = req.headers.get("authorization") || "";
    const bearer = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const headerSecret = req.headers.get("x-webhook-secret")?.trim() || "";
    const cronSecret = process.env.CRON_SECRET?.trim() || "";
    const webhookSecret = getSettings().webhookSecret.trim();

    const validBearer = Boolean(cronSecret && bearer && safeEqual(bearer, cronSecret));
    const validWebhook = Boolean(
      webhookSecret && headerSecret && safeEqual(headerSecret, webhookSecret)
    );

    if (!validBearer && !validWebhook) {
      return NextResponse.json(
        { error: "Không có quyền chạy kiểm tra quá hạn." },
        { status: 401 }
      );
    }
  }

  const result = await checkAndNotifyOverdueParcels(req.url);
  return NextResponse.json(result);
}
