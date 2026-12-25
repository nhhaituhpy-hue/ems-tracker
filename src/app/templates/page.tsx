import { AppShell } from "@/components/AppShell";
import { TemplatesClient } from "@/components/TemplatesClient";
import { getDb } from "@/lib/db";
import { requirePageUser } from "@/lib/page-auth";
import type { ChecklistTemplateDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const user = await requirePageUser();
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT id, name, description, items_json, created_at, updated_at
       FROM checklist_templates ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    description: string;
    items_json: string;
    created_at: string;
    updated_at: string;
  }>;

  const templates: ChecklistTemplateDTO[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    items: (() => {
      try {
        return JSON.parse(r.items_json);
      } catch {
        return [];
      }
    })(),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  return (
    <AppShell user={user}>
      <TemplatesClient initialTemplates={templates} />
    </AppShell>
  );
}
