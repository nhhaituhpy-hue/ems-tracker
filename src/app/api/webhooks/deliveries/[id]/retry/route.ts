import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { retryWebhookDelivery } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireAdmin(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const delivery = await retryWebhookDelivery(id);
  if (!delivery) {
    return NextResponse.json(
      { error: "Không thể gửi lại: thông báo đã xử lý, đang gửi hoặc không còn phù hợp." },
      { status: 404 }
    );
  }
  return NextResponse.json({ delivery });
}
