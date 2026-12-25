import { AppShell } from "@/components/AppShell";
import { ParcelsDashboard } from "@/components/ParcelsDashboard";
import { canViewAllParcels } from "@/lib/auth";
import { requirePageUser } from "@/lib/page-auth";
import { listParcels } from "@/lib/parcels";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requirePageUser();
  const { parcels, counts } = listParcels({ status: "all" }, user);
  const canViewAll = canViewAllParcels(user);

  return (
    <AppShell user={user}>
      <ParcelsDashboard
        initialParcels={parcels}
        initialCounts={counts}
        canViewAll={canViewAll}
        userUnit={user.unit}
      />
    </AppShell>
  );
}
