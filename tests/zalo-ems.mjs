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
  UPLOAD_DIR: join(dir, "uploads"),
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

test("group text creates a watch, no checklist or QR, safe status only", async () => {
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
  assert.equal(detail.trackingOnly, true);
  assert.equal(detail.items.length, 0);
  assert.equal(detail.qrSvg + detail.confirmToken + detail.confirmUrl, "");
  assert.ok(!JSON.stringify(v).includes(p.confirm_token));
  const { listParcels } = require("../src/lib/parcels.ts");
  assert.equal(listParcels({status:"tracking_only"}).parcels[0].id, p.id);
  assert.equal(listParcels({status:"in_transit"}).parcels.length, 0);
  assert.equal(listParcels({}).counts.tracking_only, 1);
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
const now = new Date().toISOString();
db.prepare(`INSERT INTO users(id,username,display_name,password_hash,role,created_at,updated_at)
 VALUES ('qa','qa','QA','','admin',?,?)`).run(now,now);
const session = require("../src/lib/auth.ts").createSession("qa");
function change(p, data, action = "") {
  const method = action ? "POST" : "PATCH";
  const req = new NextRequest(`http://localhost/api/parcels/${p.id}${action}`, {
    method, headers:{ ["cookie"]:"ems_session="+session }, body:JSON.stringify(data),
  });
  return require(`../src/app/api/parcels/[id]${action}/route.ts`)[method](req, {params:Promise.resolve({id:p.id})});
}
test("watch stops on delivery, no reminders or QR until explicit in-place upgrade", async () => {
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
  assert.equal((await check()).notified, 0);
  assert.equal(messages.filter(m=>m.parcel.id===p.id).length,1);
  assert.doesNotMatch(messages.find(m=>m.parcel.id===p.id).summary_text, /QR|kiểm đếm|Đội Hành chính/);
  const publicGet = async (type, token) => require(`../src/app/api/public/${type}/[token]/route.ts`).GET(
    new NextRequest("http://localhost/"), {params:Promise.resolve({token})});
  assert.equal((await publicGet("confirm",p.confirm_token)).status,404);
  const pub = await (await publicGet("status",p.status_token)).json();
  assert.equal(pub.trackingOnly,true);
  assert.equal(pub.isOverdue,false);
  assert.equal(pub.trackingMilestone,"delivered");
  assert.equal((await change(p, {}, "/regenerate-qr")).status,409);
  assert.equal((await change(p, {confirmedByName:"QA"}, "/manual-confirm")).status,409);
  assert.equal((await change(p,{trackingNumber:"XX1234567VN"})).status,409);
  const data = {upgradeToFull:true, title:"Hồ sơ kỹ thuật",items:[{title:"Biên bản"}]};
  assert.equal((await change(p,{...data,items:[]})).status,400);
  assert.equal((await change(p,{...data,trackingNumber:"XX1234567VN"})).status,400);
  assert.equal((await change(p,{...data,title:p.title})).status,400);
  assert.equal((await change(p,{...data,items:[{title:p.tracking_number}]})).status,400);
  const saved = await change(p,data);
  assert.equal(saved.status,200);
  const detail = (await saved.json()).parcel;
  assert.equal(detail.trackingOnly,false);
  assert.equal((await publicGet("status",p.status_token)).status,404);
  assert.ok(detail.qrSvg.includes("<svg"));
  assert.equal(detail.trackingAccount,"backup2");
  assert.equal(detail.trackingTrackerId,"test-tracker");
  assert.equal(detail.trackingMilestone,"delivered");
  assert.equal(find(req.trackingNumber).tracking_version,0);
  assert.equal((await change(p,data)).status,409);
  assert.equal(track.listTrackingPending().some(x=>x.id===p.id),false);
  assert.equal((await check()).notified, 1);
  assert.equal((await check()).notified, 0);
  const confirm = () => {
    const form = new FormData();
    form.set("confirmedByName", "QA");
    form.set("checkedItemIds", JSON.stringify([db.prepare("SELECT id FROM parcel_items WHERE parcel_id=?").get(p.id).id]));
    return require("../src/app/api/public/confirm/[token]/route.ts").POST(
      new NextRequest("http://localhost/", { method: "POST", body: form }),
      { params: Promise.resolve({ token: detail.confirmToken }) }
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
  db.exec(`CREATE TRIGGER fail_event BEFORE INSERT ON parcel_events
    BEGIN SELECT RAISE(ABORT, 'no event'); END`);
  try {
    await assert.rejects(send(input), /no event/);
    assert.equal(find(input.trackingNumber), undefined);
  } finally {
    db.exec("DROP TRIGGER fail_event");
  }
  assert.equal((await send(input)).status, 201);
  assert.equal((await send({ ...input, messageId: "unrelated" })).status, 409);
});
test("photo privacy, active tracker history, deduplication and promotion", async () => {
  const { createWatch } = require("../src/lib/ems-watch.ts");
  const { listParcels, listLogbook, getParcelDetail } = require("../src/lib/parcels.ts");
  const input = {trackingNumber:"EA777777777VN",senderName:"Private sender",recipientName:"Private recipient",
    carrier:"EMS",shippingFee:76543,receipt:{buffer:Buffer.from("local photo fixture"),mime:"image/png"}};
  const submit = db.transaction(() => createWatch(input));
  assert.equal(submit.immediate().state,"created");
  assert.equal(submit.immediate().state,"duplicate");
  const p = find(input.trackingNumber);
  assert.equal((await send({...body,messageId:"from-text",trackingNumber:input.trackingNumber})).status,409);
  const details = await getParcelDetail(p.id);
  assert.equal(details.receiptAttachments.length,1);
  assert.equal(details.senderName,input.senderName);
  const view = {role:"admin",unit:"",displayName:"qa"};
  assert.ok(listParcels({},view).parcels.some(r=>r.id===p.id));
  assert.ok(!JSON.stringify(listLogbook({},view)).includes(input.trackingNumber));
  const pub = await require("../src/app/api/public/status/[token]/route.ts").GET(
    new NextRequest("http://localhost/"), {params:Promise.resolve({token:p.status_token})});
  assert.doesNotMatch(JSON.stringify(await pub.json()), /Private sender|Private recipient|76543|shipping_receipt/);
  const update={trackingNumber:input.trackingNumber,parcelId:p.id,trackingVersion:0,trackingAccount:"backup",
    trackerId:"retained",milestone:"in_transit",events:[{status:"In transit",datetime:"2026-01-05T15:10:00+07:00"}]};
  assert.ok((await track.applyTrackingUpdate(update)).changed);
  const before=find(input.trackingNumber);
  const next={upgradeToFull:true,title:"Hồ sơ thiết bị",items:[{title:"Phiếu giao nhận"}]};
  const saved = await change(p,next);
  assert.equal(saved.status,200);
  const after=find(input.trackingNumber);
  for(const key of ["id","tracking_account","tracking_tracker_id","tracking_events_json","tracking_version","tracking_checked_at","sent_at"]) {
    assert.equal(after[key],before[key],key);
  }
  const pending = track.listTrackingPending().find(r=>r.id===p.id);
  assert.equal(pending.trackingAccount,"backup");assert.equal(pending.trackerId,"retained");
  assert.equal((await getParcelDetail(p.id)).receiptAttachments.length,1);
});
