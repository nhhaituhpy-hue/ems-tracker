import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireUser } from "@/lib/auth";
import { getPublicDefaults, getSettings, updateSettings } from "@/lib/settings";
import type { AppSettingsDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  if (searchParams.get("scope") === "defaults") {
    const auth = requireUser(req);
    if (auth.response) return auth.response;
    return NextResponse.json({ defaults: getPublicDefaults() });
  }

  const auth = requireAdmin(req);
  if (auth.response) return auth.response;
  return NextResponse.json({ settings: getSettings() });
}

export async function PATCH(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  let body: Partial<AppSettingsDTO>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  if (body.webhookUrl && body.webhookUrl.trim()) {
    try {
      const parsed = new URL(body.webhookUrl.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return NextResponse.json(
          { error: "Webhook URL phải bắt đầu bằng http:// hoặc https://" },
          { status: 400 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Webhook URL không đúng định dạng." },
        { status: 400 }
      );
    }
  }

  const updated = updateSettings(body);
  return NextResponse.json({ settings: updated });
}
