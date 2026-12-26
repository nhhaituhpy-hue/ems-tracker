import { NextRequest, NextResponse } from "next/server";
import { requireApiKey } from "@/lib/api-key";
import { applyTrackingUpdate } from "@/lib/tracking";
import type { ParcelTrackingEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = requireApiKey(req, "TRACKING_API_KEY");
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON không hợp lệ." }, { status: 400 });
  }

  const parcelId = String(body.parcelId || "").trim();
  if (!parcelId) {
    return NextResponse.json({ error: "Thiếu parcelId." }, { status: 400 });
  }

  const rawEvents = Array.isArray(body.events) ? body.events : [];
  const events: ParcelTrackingEvent[] = rawEvents
    .filter((e) => e && typeof e === "object")
    .slice(0, 30)
    .map((e) => {
      const ev = e as Record<string, unknown>;
      return {
        status: String(ev.status || "").slice(0, 300),
        datetime: String(ev.datetime || "").slice(0, 64),
        location: String(ev.location || "").slice(0, 200),
        milestone: String(ev.milestone || "").slice(0, 64),
      };
    });

  const result = await applyTrackingUpdate({
    parcelId,
    trackingNumber: String(body.trackingNumber || "").trim(),
    trackingVersion: typeof body.trackingVersion === "number" ? body.trackingVersion : -1,
    trackerId: String(body.trackerId || ""),
    milestone: String(body.milestone || "").slice(0, 64),
    statusCode: String(body.statusCode || "").slice(0, 128),
    events,
    checkedAt: body.checkedAt ? String(body.checkedAt) : undefined,
  });

  if (!result) {
    return NextResponse.json(
      { error: "Không tìm thấy bưu kiện." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, result });
}
