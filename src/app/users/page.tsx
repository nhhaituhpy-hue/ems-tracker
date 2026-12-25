import { AppShell } from "@/components/AppShell";
import { UsersClient } from "@/components/UsersClient";
import { mapUserRow } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { requirePageAdmin } from "@/lib/page-auth";
import type { UserRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const user = await requirePageAdmin();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, username, display_name, unit, email, role, is_active, created_at, updated_at
       FROM users ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    username: string;
    display_name: string;
    unit: string;
    email: string;
    role: UserRole;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>;

  return (
    <AppShell user={user}>
      <UsersClient initialUsers={rows.map(mapUserRow)} currentUserId={user.id} />
    </AppShell>
  );
}
