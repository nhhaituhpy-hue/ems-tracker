import { LogbookClient } from "@/components/LogbookClient";
import { canViewAllParcels } from "@/lib/auth";
import { requirePageUser } from "@/lib/page-auth";
import { listLogbook } from "@/lib/parcels";

export const dynamic = "force-dynamic";

export default async function LogbookPage() {
  const user = await requirePageUser();
  const initialData = listLogbook({ dateField: "activity" }, user);

  return (
    <LogbookClient
      initialData={initialData}
      canViewAll={canViewAllParcels(user)}
    />
  );
}
