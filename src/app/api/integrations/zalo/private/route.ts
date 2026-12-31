import { NextRequest, NextResponse } from "next/server";
import { requireApiKey } from "@/lib/api-key";
import { handlePrivateEvent } from "@/lib/zalo-private";

export const dynamic = "force-dynamic";
export const maxDuration = 70;

export async function POST(req: NextRequest) {
  const denied = requireApiKey(req, "ZALO_EMS_API_KEY");
  const headers = { "Cache-Control": "no-store" };
  if (denied) return NextResponse.json({ silent: true }, { status: denied.status, headers });
  const body: unknown = await req.json().catch(() => null);
  const reply = await handlePrivateEvent(body).catch(() => ({ silent: true }));
  return NextResponse.json(reply, { headers });
}
