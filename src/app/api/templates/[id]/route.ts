import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import type { ChecklistTemplateItem } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM checklist_templates WHERE id = ?")
    .get(id) as
    | {
        id: string;
        name: string;
        description: string;
        items_json: string;
        created_at: string;
      }
    | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Không tìm thấy mẫu checklist" }, { status: 404 });
  }

  let body: {
    name?: string;
    description?: string;
    items?: ChecklistTemplateItem[];
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ" }, { status: 400 });
  }

  const nextName =
    body.name !== undefined ? body.name.trim() || existing.name : existing.name;
  const nextDescription =
    body.description !== undefined ? body.description.trim() : existing.description;

  let nextItems: ChecklistTemplateItem[];
  if (Array.isArray(body.items)) {
    nextItems = body.items
      .map((it) => ({
        title: (it.title || "").trim(),
        quantity:
          typeof it.quantity === "number" && Number.isFinite(it.quantity)
            ? Math.max(1, Math.min(999, Math.round(it.quantity)))
            : 1,
        note: (it.note || "").trim(),
      }))
      .filter((it) => it.title.length > 0);
    if (nextItems.length === 0) {
      return NextResponse.json(
        { error: "Bộ mẫu cần ít nhất 1 đầu mục tài liệu." },
        { status: 400 }
      );
    }
  } else {
    try {
      nextItems = JSON.parse(existing.items_json);
    } catch {
      nextItems = [];
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE checklist_templates
     SET name = ?, description = ?, items_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextName, nextDescription, JSON.stringify(nextItems), now, id);

  return NextResponse.json({
    template: {
      id,
      name: nextName,
      description: nextDescription,
      items: nextItems,
      createdAt: existing.created_at,
      updatedAt: now,
    },
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const info = db
    .prepare("DELETE FROM checklist_templates WHERE id = ?")
    .run(id);
  if (info.changes === 0) {
    return NextResponse.json({ error: "Không tìm thấy mẫu checklist" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
