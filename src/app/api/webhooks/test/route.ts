import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { dispatchWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  let body: { webhookUrl?: string; webhookSecret?: string } = {};
  try {
    body = await req.json();
  } catch {
    // empty body allowed, uses saved settings
  }

  const settings = getSettings();
  const targetUrl = (body.webhookUrl ?? settings.webhookUrl).trim();
  if (!targetUrl) {
    return NextResponse.json(
      { error: "Chưa cấu hình Webhook URL." },
      { status: 400 }
    );
  }

  const delivery = await dispatchWebhook("webhook.test", null, {
    overrideUrl: targetUrl,
    overrideSecret: body.webhookSecret ?? settings.webhookSecret,
    requestUrl: req.url,
    force: true,
  });

  if (!delivery) {
    return NextResponse.json(
      { error: "Không thể gửi Webhook thử nghiệm." },
      { status: 500 }
    );
  }

  return NextResponse.json({ delivery });
}
