import type { Metadata } from "next";
import { PublicConfirmClient } from "@/components/PublicConfirmClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Xác nhận nhận hồ sơ — EMS Tracker",
  robots: { index: false, follow: false },
};

export default async function PublicConfirmPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PublicConfirmClient token={token} />;
}
