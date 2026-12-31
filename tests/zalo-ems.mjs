// Run with node --test tests/zalo-ems.mjs (Node 22+). Only an isolated DB and loopback webhook.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import ts from "typescript";
const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "ems-sandbox-"));
const server = createServer(async (req, res) => {
  let s = "";
  for await (const b of req) s += b;
  messages.push(JSON.parse(s));
  res.writeHead(httpStatus).end(JSON.stringify({ ok: httpStatus === 200 }));
});
const httpStatus = 200;
const messages = [];
server.listen(0, "127.0.0.1");
await once(server, "listening");
Object.assign(process.env, {
  DATABASE_PATH: join(dir, "test.db"),
  APP_URL: "http://localhost",
  WEBHOOK_SECRET: "",
  WEBHOOK_URL: `http://127.0.0.1:${server.address().port}/hook`,
});
// Transpile the project's TypeScript modules without a test runner dependency.
require.extensions[".ts"] = (mod, file) => {
  const load = mod.require.bind(mod);
  mod.require = (id) => load(id.startsWith("@/") ? join(process.cwd(), "src", id.slice(2)) : id);
  mod._compile(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file
  );
};
const db = require("../src/lib/db.ts").getDb();
const track = require("../src/lib/tracking.ts");
const { checkAndNotifyOverdueParcels: check } = require("../src/lib/scheduler.ts");
after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
const { NextRequest } = require("next/server");
const key = crypto.randomUUID();
process.env.ZALO_EMS_API_KEY = key;
process.env.ZALO_EMS_GROUP_ID = "allowed";
const body = { groupId: "allowed", messageId: "msg-1", trackingNumber: "ee123456789vn" };
async function send(payload = body, auth = key) {
  const route = "../src/app/api/integrations/zalo/ems/route.ts";
  const req = new NextRequest("http://localhost/api/integrations/zalo/ems", {
    method: "POST",
    headers: { "X-Api-Key": auth },
    body: JSON.stringify(payload),
  });
  return require(route).POST(req);
}
const find = (number) => db.prepare("SELECT * FROM parcels WHERE tracking_number=?").get(number);

test("Zalo creates an in-transit QR parcel, with a safe view-only acknowledgement", async () => {
  db.prepare("UPDATE app_settings SET value=? WHERE key=?").run("7", "default_overdue_days");
  const r = await send();
  assert.equal(r.status, 201);
  const v = await r.json();
  const p = find("EE123456789VN");
  assert.equal(v.code, p.code);
  assert.equal(v.state, "created");
  assert.equal(v.statusPath, `/s/${p.status_token}`);
  assert.equal(p.status, "in_transit");
  assert.equal(p.overdue_days, 7);
  assert.equal(p.created_by, null);
  assert.equal(p.tracking_account, "");
  assert.equal(track.listTrackingPending()[0].id, p.id);
  const detail = await require("../src/lib/parcels.ts").getParcelDetail(p.id);
  assert.equal(detail.items.length, 1);
  assert.ok(detail.qrSvg.includes("<svg"));
  assert.ok(p.confirm_token && !JSON.stringify(v).includes(p.confirm_token));
  assert.equal(messages.length, 0);
});
test("wrong group, missing auth, malformed input never enter the queue", async () => {
  const before = track.listTrackingPending().length;
  assert.equal((await send(body, "not-the-key")).status, 401);
  assert.equal((await send({ ...body, groupId: "other" })).status, 403);
  for (const trackingNumber of ["", "123", "HELLOO", "EMS 123456", "A1234567\n", "<script>", "1".repeat(41)]) {
    assert.equal((await send({ ...body, trackingNumber })).status, 400);
  }
  assert.equal((await send({ ...body, messageId: "" })).status, 400);
  assert.equal(track.listTrackingPending().length, before);
});

test("one message cannot create twice, even after editing the number; duplicates leak no link", async () => {
  const req = { ...body, trackingNumber: "EE222222222VN", messageId: "second" };
  assert.equal((await send(req)).status, 201);
  const p = find(req.trackingNumber);
  const duplicate = await send({ ...req, messageId: "another" });
  assert.equal(duplicate.status, 409);
  assert.deepEqual(await duplicate.json(), { state: "duplicate" });
  db.prepare("UPDATE parcels SET tracking_number='EE333333333VN' WHERE id=?").run(p.id);
  for (const messageId of ["second", "another"]) {
    assert.deepEqual(await (await send({ ...req, messageId })).json(), { state: "replayed" });
  }
  assert.equal(find(req.trackingNumber), undefined);
});
test("a Zalo shipment stops tracking at delivery; overdue reminder and one-use QR remain independent", async () => {
  const req = { ...body, trackingNumber: "EH999999999VN", messageId: "delivery" };
  assert.equal((await send(req)).status, 201);
  const p = find(req.trackingNumber);
  const update = { parcelId: p.id, trackingNumber: p.tracking_number, trackingVersion: 0,
    trackingAccount: "backup2", trackerId: "test-tracker", milestone: "delivered", events: [] };
  assert.equal((await track.applyTrackingUpdate(update)).changed, true);
  assert.equal((await track.applyTrackingUpdate(update)).changed, false);
  assert.equal(track.listTrackingPending().some(x => x.id === p.id), false);
  assert.equal(find(p.tracking_number).status, "in_transit");
  db.prepare("UPDATE parcels SET sent_at=? WHERE id=?").run("2024-01-01T00:00:00+07:00", p.id);
  assert.equal((await check()).notified, 1);
  assert.equal((await check()).notified, 0);
  const confirm = () => {
    const form = new FormData();
    form.set("confirmedByName", "QA");
    form.set("checkedItemIds", JSON.stringify([db.prepare("SELECT id FROM parcel_items WHERE parcel_id=?").get(p.id).id]));
    return require("../src/app/api/public/confirm/[token]/route.ts").POST(
      new NextRequest("http://localhost/", { method: "POST", body: form }),
      { params: Promise.resolve({ token: p.confirm_token }) }
    );
  };
  assert.equal((await confirm()).status, 200);
  assert.equal((await confirm()).status, 409);
  assert.equal(find(p.tracking_number).status, "confirmed");
  const emitted = messages.filter(m => m.parcel.id === p.id);
  assert.deepEqual(emitted.map(m => m.event), ["parcel.delivered", "parcel.overdue", "parcel.confirmed"]);
  assert.ok(emitted.every(m => m.summary_text.includes("/s/") && !m.summary_text.includes("/c/")));
});
test("failed creation rolls back the command receipt and does not block a retry", async () => {
  const input = { ...body, messageId: "rollback", trackingNumber: "EE444444444VN" };
  db.exec(`CREATE TRIGGER fail_checklist BEFORE INSERT ON parcel_items
    BEGIN SELECT RAISE(ABORT, 'no checklist'); END`);
  try {
    await assert.rejects(send(input), /no checklist/);
    assert.equal(find(input.trackingNumber), undefined);
  } finally {
    db.exec("DROP TRIGGER fail_checklist");
  }
  assert.equal((await send(input)).status, 201);
  assert.equal((await send({ ...input, messageId: "unrelated" })).status, 409);
});
