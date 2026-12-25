import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { ParcelDetailView } from "@/components/ParcelDetailView";
import { requirePageUser } from "@/lib/page-auth";
import { getParcelDetail } from "@/lib/parcels";

export const dynamic = "force-dynamic";

export default async function ParcelDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePageUser();
  const { id } = await params;

  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || "http";
  const parcel = await getParcelDetail(id, `${proto}://${host}`);

  if (!parcel) {
    notFound();
  }

  return (
    <AppShell user={user}>
      <ParcelDetailView initialParcel={parcel} userRole={user.role} />
    </AppShell>
  );
}
