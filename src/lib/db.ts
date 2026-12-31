import Database from "better-sqlite3";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { ChecklistTemplateItem, WebhookEventType } from "./types";

// Use only SQLite built-ins so offline integrity checks and backups work too.
// New API writes already remove whitespace. Match common legacy label separators
// without rewriting existing numbers (that would reset the associated trackers).
export const TRACKING_KEY_SQL =
  "upper(replace(replace(replace(replace(replace(tracking_number, ' ', ''), char(9), ''), char(10), ''), char(13), ''), char(160), ''))";

const DEFAULT_WEBHOOK_EVENTS: WebhookEventType[] = [
  "parcel.delivered",
  "parcel.confirmed",
  "parcel.confirmed_partial",
  "parcel.overdue",
];

const DEFAULT_TEMPLATES: Array<{
  name: string;
  description: string;
  items: ChecklistTemplateItem[];
}> = [
  {
    name: "Hồ sơ thanh toán / Chứng từ",
    description: "Bộ chứng từ đề nghị thanh toán gửi Đội Hành chính Tổng hợp",
    items: [
      { title: "Giấy đề nghị thanh toán (bản gốc)", quantity: 1 },
      { title: "Hóa đơn GTGT / Biên lai hợp lệ", quantity: 1 },
      { title: "Biên bản nghiệm thu / Bàn giao", quantity: 2 },
      { title: "Hợp đồng / Báo giá kèm theo", quantity: 1 },
    ],
  },
  {
    name: "Công văn / Văn bản trình ký",
    description: "Hồ sơ công văn, tờ trình hoặc quyết định cần trình ký, đóng dấu",
    items: [
      { title: "Tờ trình / Công văn chính", quantity: 2 },
      { title: "Phụ lục / Tài liệu đính kèm", quantity: 1 },
      { title: "Phiếu trình xử lý văn bản", quantity: 1 },
    ],
  },
  {
    name: "Hồ sơ nhân sự",
    description: "Hợp đồng lao động, quyết định tiếp nhận, nghỉ phép hoặc bảo hiểm",
    items: [
      { title: "Hợp đồng lao động (02 bản gốc)", quantity: 2 },
      { title: "Bản sao CCCD / Văn bằng chứng chỉ", quantity: 1 },
      { title: "Phiếu thông tin nhân sự", quantity: 1 },
    ],
  },
  {
    name: "Thanh toán công tác phí (GĐĐ + ĐNTT + ĐNGQCV + HĐ vé)",
    description: "Bộ chứng từ công tác phí thường gửi từ các đài (Tuy Hòa, Phú Bài, Đồng Hới...)",
    items: [
      { title: "Giấy đi đường (GĐĐ)", quantity: 1 },
      { title: "Giấy đề nghị thanh toán (ĐNTT)", quantity: 1 },
      { title: "Đề nghị giải quyết công việc (ĐNGQCV)", quantity: 1 },
      { title: "Hóa đơn vé (HĐ vé)", quantity: 1 },
    ],
  },
];

let dbInstance: Database.Database | null = null;
let initializedPath: string | null = null;

export function getDatabasePath(): string {
  return (
    process.env.DATABASE_PATH ||
    path.join(process.cwd(), "data", "ems-tracker.db")
  );
}

function initializeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'office', 'staff')) DEFAULT 'staff',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS checklist_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS parcels (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      sender_name TEXT NOT NULL DEFAULT '',
      sender_unit TEXT NOT NULL DEFAULT '',
      sender_phone TEXT NOT NULL DEFAULT '',
      sender_address TEXT NOT NULL DEFAULT '',
      recipient_dept TEXT NOT NULL DEFAULT 'Đội Hành chính Tổng hợp',
      recipient_contact TEXT NOT NULL DEFAULT '',
      recipient_phone TEXT NOT NULL DEFAULT '',
      recipient_address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('draft', 'in_transit', 'confirmed', 'partial', 'cancelled')) DEFAULT 'draft',
      tracking_only INTEGER NOT NULL DEFAULT 0 CHECK(tracking_only IN (0,1)),
      tracking_number TEXT NOT NULL DEFAULT '',
      carrier TEXT NOT NULL DEFAULT 'EMS',
      tracking_milestone TEXT NOT NULL DEFAULT '',
      tracking_status_code TEXT NOT NULL DEFAULT '',
      tracking_events_json TEXT NOT NULL DEFAULT '[]',
      tracking_checked_at TEXT,
      tracking_tracker_id TEXT NOT NULL DEFAULT '',
      shipping_fee INTEGER,
      sent_at TEXT,
      overdue_days INTEGER NOT NULL DEFAULT 3,
      overdue_notified_at TEXT,
      confirm_token TEXT NOT NULL UNIQUE,
      status_token TEXT NOT NULL DEFAULT '',
      token_revoked_at TEXT,
      confirmed_at TEXT,
      confirmed_by_name TEXT NOT NULL DEFAULT '',
      confirmed_by_dept TEXT NOT NULL DEFAULT '',
      confirm_method TEXT CHECK(confirm_method IN ('qr', 'manual')),
      confirm_note TEXT NOT NULL DEFAULT '',
      confirm_ip TEXT NOT NULL DEFAULT '',
      confirm_user_agent TEXT NOT NULL DEFAULT '',
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS parcel_items (
      id TEXT PRIMARY KEY,
      parcel_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      is_checked INTEGER NOT NULL DEFAULT 0,
      checked_note TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (parcel_id) REFERENCES parcels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      parcel_id TEXT NOT NULL,
      parcel_item_id TEXT,
      kind TEXT NOT NULL CHECK(kind IN ('parcel_overview', 'item_reference', 'shipping_receipt', 'confirm_proof')),
      storage_filename TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (parcel_id) REFERENCES parcels(id) ON DELETE CASCADE,
      FOREIGN KEY (parcel_item_id) REFERENCES parcel_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parcel_events (
      id TEXT PRIMARY KEY,
      parcel_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor_name TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL,
      meta_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (parcel_id) REFERENCES parcels(id) ON DELETE CASCADE
    );

    -- Expiring OTP bindings and short-lived OCR proposals, never public.
    CREATE TABLE IF NOT EXISTS zalo_ems_private (
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL,
      image BLOB,
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_zalo_private_expiry ON zalo_ems_private(expires);
    -- Retain only opaque message fingerprints, even if the parcel is later removed.
    CREATE TABLE IF NOT EXISTS zalo_ems_receipts (
      event_id TEXT PRIMARY KEY NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notification_jobs (
      id TEXT PRIMARY KEY,
      parcel_id TEXT NOT NULL REFERENCES parcels(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      shipment_key TEXT NOT NULL,
      tracking_version INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      due_at INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL DEFAULT 'waiting',
      UNIQUE(parcel_id,event_type,shipment_key)
    );
    CREATE INDEX IF NOT EXISTS idx_notification_due ON notification_jobs(state,due_at);

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      parcel_id TEXT,
      event_type TEXT NOT NULL,
      target_url TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('success', 'failed')),
      http_status INTEGER,
      response_body TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (parcel_id) REFERENCES parcels(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_parcels_status ON parcels(status);
    CREATE INDEX IF NOT EXISTS idx_parcels_confirm_token ON parcels(confirm_token);
    CREATE INDEX IF NOT EXISTS idx_parcels_tracking_number ON parcels(tracking_number);
    CREATE INDEX IF NOT EXISTS idx_parcels_created_at ON parcels(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_parcel_items_parcel_id ON parcel_items(parcel_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_parcel_id ON attachments(parcel_id);
    CREATE INDEX IF NOT EXISTS idx_attachments_item_id ON attachments(parcel_item_id);
    CREATE INDEX IF NOT EXISTS idx_parcel_events_parcel_id ON parcel_events(parcel_id);
    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_created_at ON webhook_deliveries(created_at DESC);
  `);

  // Idempotent migration for existing databases created before sender_unit was added
  const parcelCols = db
    .prepare("PRAGMA table_info(parcels)")
    .all() as Array<{ name: string }>;
  if (!parcelCols.some((c) => c.name === "sender_unit")) {
    db.exec("ALTER TABLE parcels ADD COLUMN sender_unit TEXT NOT NULL DEFAULT ''");
  }

  // Idempotent migration for the read-only public status token (/s/<token>)
  if (!parcelCols.some((c) => c.name === "status_token")) {
    db.exec("ALTER TABLE parcels ADD COLUMN status_token TEXT NOT NULL DEFAULT ''");
  }

  // Idempotent migration for Ship24 tracking fields
  const trackingCols: Array<[string, string]> = [
    ["tracking_only", "ALTER TABLE parcels ADD COLUMN tracking_only INTEGER NOT NULL DEFAULT 0 CHECK(tracking_only IN (0,1))"],
    ["tracking_issue_at", "ALTER TABLE parcels ADD COLUMN tracking_issue_at TEXT"],
    ["tracking_issue", "ALTER TABLE parcels ADD COLUMN tracking_issue TEXT NOT NULL DEFAULT ''"],
    ["tracking_attempt", "ALTER TABLE parcels ADD COLUMN tracking_attempt TEXT NOT NULL DEFAULT ''"],
    ["tracking_lease_until", "ALTER TABLE parcels ADD COLUMN tracking_lease_until INTEGER NOT NULL DEFAULT 0"],
    ["tracking_ambiguous", "ALTER TABLE parcels ADD COLUMN tracking_ambiguous INTEGER NOT NULL DEFAULT 0"],
    ["tracking_account", "ALTER TABLE parcels ADD COLUMN tracking_account TEXT NOT NULL DEFAULT '' CHECK(tracking_account IN ('','primary','backup','backup2'))"],
    ["postal_accepted_at", "ALTER TABLE parcels ADD COLUMN postal_accepted_at TEXT"],
    ["tracking_version", "ALTER TABLE parcels ADD COLUMN tracking_version INTEGER NOT NULL DEFAULT 0"],
    ["tracking_milestone", "ALTER TABLE parcels ADD COLUMN tracking_milestone TEXT NOT NULL DEFAULT ''"],
    ["tracking_status_code", "ALTER TABLE parcels ADD COLUMN tracking_status_code TEXT NOT NULL DEFAULT ''"],
    ["tracking_events_json", "ALTER TABLE parcels ADD COLUMN tracking_events_json TEXT NOT NULL DEFAULT '[]'"],
    ["tracking_checked_at", "ALTER TABLE parcels ADD COLUMN tracking_checked_at TEXT"],
    ["tracking_tracker_id", "ALTER TABLE parcels ADD COLUMN tracking_tracker_id TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, ddl] of trackingCols) {
    if (!parcelCols.some((c) => c.name === col)) {
      db.exec(ddl);
    }
  }
  db.exec(`UPDATE parcels SET tracking_account='primary' WHERE tracking_tracker_id != '' AND tracking_account='';
    CREATE TRIGGER IF NOT EXISTS parcels_reset_account
    AFTER UPDATE OF tracking_number ON parcels WHEN NEW.tracking_number <> OLD.tracking_number
    BEGIN
      UPDATE parcels SET tracking_issue_at=NULL,tracking_issue='',tracking_account='',tracking_attempt='',tracking_lease_until=0,tracking_ambiguous=0 WHERE id=NEW.id;
    END;`);
  // SQLite cannot alter a CHECK constraint: rebuild parcels when an older
  // database still only allows primary/backup, keeping every row, index and trigger.
  const oldAccountCheck = "CHECK(tracking_account IN ('','primary','backup'))";
  const parcelsTableSql = (
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'parcels'").get() as
      | { sql: string }
      | undefined
  )?.sql;
  if (parcelsTableSql && parcelsTableSql.includes(oldAccountCheck)) {
    const objects = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE tbl_name = 'parcels' AND type IN ('index', 'trigger') AND sql IS NOT NULL"
      )
      .all() as Array<{ sql: string }>;
    const columns = (db.prepare("PRAGMA table_info(parcels)").all() as Array<{ name: string }>)
      .map((c) => `"${c.name}"`)
      .join(", ");
    const rebuiltSql = parcelsTableSql
      .replace(/^CREATE TABLE\s+parcels\b/i, "CREATE TABLE parcels_rebuilt")
      .replace(
        oldAccountCheck,
        "CHECK(tracking_account IN ('','primary','backup','backup2'))"
      );
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(rebuiltSql);
        db.exec(`INSERT INTO parcels_rebuilt (${columns}) SELECT ${columns} FROM parcels`);
        db.exec("DROP TABLE parcels");
        db.exec("ALTER TABLE parcels_rebuilt RENAME TO parcels");
        for (const obj of objects) db.exec(obj.sql);
      })();
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }
  db.exec(`CREATE TRIGGER IF NOT EXISTS parcels_reset_tracking
    AFTER UPDATE OF tracking_number ON parcels WHEN NEW.tracking_number <> OLD.tracking_number
    BEGIN
      UPDATE parcels SET tracking_version = OLD.tracking_version + 1, postal_accepted_at = NULL,
        tracking_milestone = '', tracking_tracker_id = '', tracking_checked_at = NULL,
        tracking_status_code = '', tracking_events_json = '[]', overdue_notified_at = NULL
      WHERE id = NEW.id;
    END`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS uq_parcels_tracking_number
    ON parcels(${TRACKING_KEY_SQL}) WHERE ${TRACKING_KEY_SQL} <> ''`);
  const missingStatusTokens = db
    .prepare("SELECT id FROM parcels WHERE status_token = '' OR status_token IS NULL")
    .all() as Array<{ id: string }>;
  if (missingStatusTokens.length > 0) {
    const setStatusToken = db.prepare(
      "UPDATE parcels SET status_token = ? WHERE id = ?"
    );
    const backfillStatusTokens = db.transaction(() => {
      for (const row of missingStatusTokens) {
        setStatusToken.run(crypto.randomBytes(24).toString("base64url"), row.id);
      }
    });
    backfillStatusTokens();
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_parcels_status_token ON parcels(status_token)"
  );

  // Idempotent migration for existing databases created before users.unit and 'office' role
  const usersTableMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql: string } | undefined;
  const userCols = db
    .prepare("PRAGMA table_info(users)")
    .all() as Array<{ name: string }>;
  const hasUnitCol = userCols.some((c) => c.name === "unit");
  const hasOfficeRole = Boolean(usersTableMeta?.sql?.includes("'office'"));

  if (!hasUnitCol || !hasOfficeRole) {
    db.pragma("foreign_keys = OFF");
    try {
      const migrateUsersTx = db.transaction(() => {
        db.exec(`
          CREATE TABLE users_migrated (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            display_name TEXT NOT NULL,
            unit TEXT NOT NULL DEFAULT '',
            email TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('admin', 'office', 'staff')) DEFAULT 'staff',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO users_migrated (id, username, display_name, unit, email, password_hash, role, is_active, created_at, updated_at)
          SELECT id, username, display_name, ${hasUnitCol ? "COALESCE(unit, '')" : "''"}, email, password_hash, role, is_active, created_at, updated_at
          FROM users;
          DROP TABLE users;
          ALTER TABLE users_migrated RENAME TO users;
        `);
      });
      migrateUsersTx();
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }

  const now = new Date().toISOString();
  const insertSetting = db.prepare(
    "INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)"
  );

  const defaultSettings: Array<[string, string]> = [
    ["app_url", ""],
    ["webhook_url", ""],
    ["webhook_secret", ""],
    ["webhook_events", JSON.stringify(DEFAULT_WEBHOOK_EVENTS)],
    ["default_overdue_days", "3"],
    ["overdue_business_days_only", "true"],
    ["default_sender_name", ""],
    ["default_sender_unit", ""],
    ["default_sender_phone", ""],
    ["default_sender_address", ""],
    ["default_recipient_dept", "Đội Hành chính Tổng hợp"],
    ["default_recipient_phone", ""],
    ["default_recipient_address", ""],
  ];

  const seedTx = db.transaction(() => {
    for (const [k, v] of defaultSettings) {
      insertSetting.run(k, v, now);
    }

    const seededFlag = db
      .prepare("SELECT value FROM app_settings WHERE key = '_seeded_templates'")
      .get() as { value: string } | undefined;

    if (!seededFlag) {
      const insertTemplate = db.prepare(
        `INSERT INTO checklist_templates (id, name, description, items_json, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`
      );
      for (const tpl of DEFAULT_TEMPLATES) {
        insertTemplate.run(
          crypto.randomUUID(),
          tpl.name,
          tpl.description,
          JSON.stringify(tpl.items),
          now,
          now
        );
      }
      insertSetting.run("_seeded_templates", "1", now);
    }
  });

  seedTx();
  // Opt the existing standard notification set into delivery once. Preserve custom opt-outs.
  db.transaction(() => {
    if (insertSetting.run("_delivery_notifications_v1", "1", now).changes) {
      const current = db.prepare("SELECT value FROM app_settings WHERE key = 'webhook_events'").get() as {value: string};
      if (current.value === JSON.stringify(DEFAULT_WEBHOOK_EVENTS.slice(1))) {
        db.prepare("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = 'webhook_events'")
          .run(JSON.stringify(DEFAULT_WEBHOOK_EVENTS), now);
      }
    }
  })();
}

export function getDb(): Database.Database {
  const dbPath = getDatabasePath();
  if (dbInstance && initializedPath === dbPath) {
    return dbInstance;
  }
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close error
    }
  }
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  initializeSchema(db);

  dbInstance = db;
  initializedPath = dbPath;
  return db;
}
