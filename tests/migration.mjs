// Run with node --test tests/migration.mjs. Builds a pre-backup2 database, then opens it with src/lib/db.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import Database from "better-sqlite3";
const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "ems-migration-"));
const file = join(dir, "old.db");
require.extensions[".ts"] = (mod, f) => {
  const load = mod.require.bind(mod);
  mod.require = (id) => load(id.startsWith("@/") ? join(process.cwd(), "src", id.slice(2)) : id);
  mod._compile(
    ts.transpileModule(readFileSync(f, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    f
  );
};
const old = new Database(file);
old.pragma("foreign_keys = ON");
old.exec(`
CREATE TABLE users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin', 'office', 'staff')) DEFAULT 'staff',
  is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE parcels (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '', sender_unit TEXT NOT NULL DEFAULT '', sender_phone TEXT NOT NULL DEFAULT '',
  sender_address TEXT NOT NULL DEFAULT '', recipient_dept TEXT NOT NULL DEFAULT 'Đội Hành chính Tổng hợp',
  recipient_contact TEXT NOT NULL DEFAULT '', recipient_phone TEXT NOT NULL DEFAULT '', recipient_address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK(status IN ('draft','in_transit','confirmed','partial','cancelled')) DEFAULT 'draft',
  tracking_number TEXT NOT NULL DEFAULT '', carrier TEXT NOT NULL DEFAULT 'EMS',
  shipping_fee INTEGER, sent_at TEXT, overdue_days INTEGER NOT NULL DEFAULT 3, overdue_notified_at TEXT,
  confirm_token TEXT NOT NULL UNIQUE, token_revoked_at TEXT, confirmed_at TEXT,
  confirmed_by_name TEXT NOT NULL DEFAULT '', confirmed_by_dept TEXT NOT NULL DEFAULT '',
  confirm_method TEXT CHECK(confirm_method IN ('qr','manual')), confirm_note TEXT NOT NULL DEFAULT '',
  confirm_ip TEXT NOT NULL DEFAULT '', confirm_user_agent TEXT NOT NULL DEFAULT '', created_by TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  status_token TEXT NOT NULL DEFAULT '', tracking_milestone TEXT NOT NULL DEFAULT '',
  tracking_status_code TEXT NOT NULL DEFAULT '', tracking_events_json TEXT NOT NULL DEFAULT '[]',
  tracking_checked_at TEXT, tracking_tracker_id TEXT NOT NULL DEFAULT '', postal_accepted_at TEXT,
  tracking_version INTEGER NOT NULL DEFAULT 0, tracking_issue_at TEXT, tracking_issue TEXT NOT NULL DEFAULT '',
  tracking_attempt TEXT NOT NULL DEFAULT '', tracking_lease_until INTEGER NOT NULL DEFAULT 0,
  tracking_ambiguous INTEGER NOT NULL DEFAULT 0,
  tracking_account TEXT NOT NULL DEFAULT '' CHECK(tracking_account IN ('','primary','backup')),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE parcel_items (
  id TEXT PRIMARY KEY, parcel_id TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '', is_checked INTEGER NOT NULL DEFAULT 0,
  checked_note TEXT NOT NULL DEFAULT '', FOREIGN KEY (parcel_id) REFERENCES parcels(id) ON DELETE CASCADE
);
CREATE INDEX idx_parcels_status ON parcels(status);
CREATE INDEX idx_parcels_confirm_token ON parcels(confirm_token);
CREATE INDEX idx_parcels_tracking_number ON parcels(tracking_number);
CREATE INDEX idx_parcels_created_at ON parcels(created_at DESC);
CREATE UNIQUE INDEX idx_parcels_status_token ON parcels(status_token);
CREATE INDEX idx_parcel_items_parcel_id ON parcel_items(parcel_id);
CREATE TRIGGER parcels_reset_account AFTER UPDATE OF tracking_number ON parcels WHEN NEW.tracking_number <> OLD.tracking_number
BEGIN
  UPDATE parcels SET tracking_issue_at=NULL,tracking_issue='',tracking_account='',tracking_attempt='',tracking_lease_until=0,tracking_ambiguous=0 WHERE id=NEW.id;
END;
CREATE TRIGGER parcels_reset_tracking AFTER UPDATE OF tracking_number ON parcels WHEN NEW.tracking_number <> OLD.tracking_number
BEGIN
  UPDATE parcels SET tracking_version = OLD.tracking_version + 1, postal_accepted_at = NULL,
    tracking_milestone = '', tracking_tracker_id = '', tracking_checked_at = NULL,
    tracking_status_code = '', tracking_events_json = '[]', overdue_notified_at = NULL
  WHERE id = NEW.id;
END;
`);
const t = "2026-12-26T10:00:00.000Z";
old.prepare("INSERT INTO parcels(id,code,title,status,tracking_number,confirm_token,status_token,tracking_tracker_id,tracking_account,tracking_milestone,tracking_events_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .run("p1", "EMS-1", "Hồ sơ cũ", "confirmed", "EE123", "c1", "s1", "trk1", "primary", "in_transit", '[{"status":"x"}]', t, t);
old.prepare("INSERT INTO parcel_items(id,parcel_id,title) VALUES (?,?,?)").run("i1", "p1", "Mục A");
old.close();

process.env.DATABASE_PATH = file;
const db = require("../src/lib/db.ts").getDb();
test("old CHECK is rebuilt to allow backup2 without losing data, indexes, triggers or foreign keys", () => {
  const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='parcels'").get().sql;
  assert.ok(sql.includes("'backup2'"), sql);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='parcels_rebuilt'").get(), undefined);
  const row = db.prepare("SELECT title,tracking_tracker_id,tracking_account,tracking_milestone,tracking_events_json FROM parcels WHERE id='p1'").get();
  assert.deepEqual({ ...row }, {
    title: "Hồ sơ cũ", tracking_tracker_id: "trk1", tracking_account: "primary",
    tracking_milestone: "in_transit", tracking_events_json: '[{"status":"x"}]',
  });
  assert.equal(db.prepare("SELECT title FROM parcel_items WHERE id='i1'").get().title, "Mục A");
  for (const name of ["idx_parcels_status","idx_parcels_confirm_token","idx_parcels_tracking_number","idx_parcels_created_at","idx_parcels_status_token","idx_parcel_items_parcel_id"]) {
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name=?").get(name), name);
  }
  assert.equal(db.prepare("SELECT tracking_only FROM parcels WHERE id='p1'").get().tracking_only,0);
  assert.equal(db.prepare("SELECT count(*) n FROM zalo_ems_private").get().n,0);
  assert.equal(db.pragma("foreign_keys", { simple: true }), 1);
  assert.throws(() => db.prepare("INSERT INTO parcel_items(id,parcel_id,title) VALUES ('bad','missing','x')").run(), /FOREIGN KEY/);
  db.prepare("UPDATE parcels SET tracking_account='backup2' WHERE id='p1'").run();
  assert.equal(db.prepare("SELECT tracking_account FROM parcels WHERE id='p1'").get().tracking_account, "backup2");
  db.prepare("UPDATE parcels SET tracking_number='EE456' WHERE id='p1'").run();
  const after = db.prepare("SELECT tracking_account,tracking_version,tracking_tracker_id,tracking_milestone FROM parcels WHERE id='p1'").get();
  assert.deepEqual({ ...after }, { tracking_account: "", tracking_version: 1, tracking_tracker_id: "", tracking_milestone: "" });
  db.prepare("DELETE FROM parcels WHERE id='p1'").run();
  assert.equal(db.prepare("SELECT count(*) AS n FROM parcel_items WHERE parcel_id='p1'").get().n, 0);
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
