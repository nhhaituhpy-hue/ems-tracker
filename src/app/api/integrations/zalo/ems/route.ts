import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireApiKey } from "@/lib/api-key";
import { getDb } from "@/lib/db";
import { createWatch } from "@/lib/ems-watch";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const denied = requireApiKey(req, "ZALO_EMS_API_KEY");
  if (denied) return denied;
  const group = process.env.ZALO_EMS_GROUP_ID?.trim();
  const input = await req.json().catch(() => null);
  if (!group || input?.groupId !== group) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { messageId, trackingNumber } = input;
  if (
    typeof messageId !== "string" || !/^\S{1,160}$/.test(messageId) ||
    typeof trackingNumber !== "string" ||
    !/^(?=.*\d)[a-zA-Z0-9][a-zA-Z0-9-]{4,38}[a-zA-Z0-9]$/.test(trackingNumber)
  ) {
    return NextResponse.json({ error: "Invalid EMS command" }, { status: 400 });
  }
  const number = trackingNumber.toUpperCase();
  const db = getDb();
  const result = db.transaction(() => {
    const event = crypto.createHash("sha256").update(JSON.stringify([group, messageId])).digest("hex");
    const claim = db.prepare(`INSERT INTO zalo_ems_receipts(event_id) VALUES (?)
      ON CONFLICT(event_id) DO NOTHING`).run(event);
    if (!claim.changes) return { state: "replayed" };
    return createWatch({ trackingNumber: number });
  }).immediate();
  const status = result.state === "created" ? 201 : result.state === "duplicate" ? 409 : 200;
  return NextResponse.json(result, { status, headers: { "Cache-Control": "no-store" } });
}