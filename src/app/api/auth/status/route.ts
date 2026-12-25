import { NextRequest, NextResponse } from "next/server";
import { getRequestUser, hasAnyUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const initialized = hasAnyUser();
  const setupSecretRequired = Boolean(process.env.SETUP_SECRET);
  const user = initialized ? getRequestUser(req) : null;

  return NextResponse.json({
    initialized,
    setupSecretRequired,
    user,
  });
}
