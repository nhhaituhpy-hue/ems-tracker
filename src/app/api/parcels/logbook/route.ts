import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { listLogbook } from "@/lib/parcels";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { searchParams } = new URL(req.url);
  const dateFieldRaw = searchParams.get("dateField");
  const dateField = dateFieldRaw === "confirmed" ? "confirmed" : "activity";
  const unit = searchParams.get("unit") || "all";
  const status = searchParams.get("status") || "all";
  const q = searchParams.get("q") || "";
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";

  const logbook = listLogbook({ dateField, unit, status, q, from, to }, auth.user);
  return NextResponse.json(logbook);
}
