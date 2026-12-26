import { NextRequest, NextResponse } from "next/server";
import { requireApiKey } from "@/lib/api-key";
import { listTrackingPending } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = requireApiKey(req, "TRACKING_API_KEY");
  if (denied) return denied;

  const limitParam = Number(new URL(req.url).searchParams.get("limit") || "20");
  const limit = Number.isFinite(limitParam)
    ? Math.min(50, Math.max(1, Math.round(limitParam)))
    : 20;

  const parcels = listTrackingPending(limit);
  return NextResponse.json(
    { count: parcels.length, parcels },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
