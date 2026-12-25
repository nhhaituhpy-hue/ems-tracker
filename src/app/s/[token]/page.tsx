import type { Metadata } from "next";
import { PublicStatusClient } from "@/components/PublicStatusClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trạng thái bưu kiện — EMS Tracker",
  robots: { index: false, follow: false },
};

export default async function PublicStatusPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PublicStatusClient token={token} />;
}
