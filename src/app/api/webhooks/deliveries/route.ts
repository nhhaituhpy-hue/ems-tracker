import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listWebhookDeliveries } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  const { searchParams } = new URL(req.url);
  const limit = Number.parseInt(searchParams.get("limit") || "50", 10);
  const deliveries = listWebhookDeliveries(Number.isFinite(limit) ? limit : 50);
  return NextResponse.json({ deliveries });
}
