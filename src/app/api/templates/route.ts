import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import type { ChecklistTemplateDTO, ChecklistTemplateItem } from "@/lib/types";

export const dynamic = "force-dynamic";

function mapTemplateRow(row: {
  id: string;
  name: string;
  description: string;
  items_json: string;
  created_at: string;
  updated_at: string;
}): ChecklistTemplateDTO {
  let items: ChecklistTemplateItem[] = [];
  try {
    const parsed = JSON.parse(row.items_json);
    if (Array.isArray(parsed)) items = parsed;
  } catch {
    items = [];
  }
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    items,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, name, description, items_json, created_at, updated_at
       FROM checklist_templates
       ORDER BY created_at ASC`
    )
    .all() as Array<{
    id: string;
    name: string;
    description: string;
    items_json: string;
    created_at: string;
    updated_at: string;
  }>;

  return NextResponse.json({ templates: rows.map(mapTemplateRow) });
}

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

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

  const name = (body.name || "").trim();
  const description = (body.description || "").trim();
  const items = (Array.isArray(body.items) ? body.items : [])
    .map((it) => ({
      title: (it.title || "").trim(),
      quantity:
        typeof it.quantity === "number" && Number.isFinite(it.quantity)
          ? Math.max(1, Math.min(999, Math.round(it.quantity)))
          : 1,
      note: (it.note || "").trim(),
    }))
    .filter((it) => it.title.length > 0);

  if (!name) {
    return NextResponse.json(
      { error: "Vui lòng nhập tên bộ mẫu checklist." },
      { status: 400 }
    );
  }
  if (items.length === 0) {
    return NextResponse.json(
      { error: "Bộ mẫu cần ít nhất 1 đầu mục tài liệu." },
      { status: 400 }
    );
  }

  const db = getDb();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const itemsJson = JSON.stringify(items);

  db.prepare(
    `INSERT INTO checklist_templates (id, name, description, items_json, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, name, description, itemsJson, auth.user.id, now, now);

  return NextResponse.json(
    {
      template: {
        id,
        name,
        description,
        items,
        createdAt: now,
        updatedAt: now,
      },
    },
    { status: 201 }
  );
}
