import { ParcelsDashboard } from "@/components/ParcelsDashboard";
import { canViewAllParcels } from "@/lib/auth";
import { requirePageUser } from "@/lib/page-auth";
import { listParcels } from "@/lib/parcels";
import { trackingWarnings } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requirePageUser();
  const { parcels, counts } = listParcels({ status: "all" }, user);
  const canViewAll = canViewAllParcels(user);

  return (
    <ParcelsDashboard
      initialTrackingWarnings={trackingWarnings(user.role)}
      initialParcels={parcels}
      initialCounts={counts}
      canViewAll={canViewAll}
      userUnit={user.unit}
    />
  );
}
