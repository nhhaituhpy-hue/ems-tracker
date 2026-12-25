import { SettingsClient } from "@/components/SettingsClient";
import { requirePageAdmin } from "@/lib/page-auth";
import { getSettings } from "@/lib/settings";
import { listWebhookDeliveries } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requirePageAdmin();
  const settings = getSettings();
  const deliveries = listWebhookDeliveries(50);

  return (
    <SettingsClient initialSettings={settings} initialDeliveries={deliveries} />
  );
}
