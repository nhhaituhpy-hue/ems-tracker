// Run with node --test tests/tracking.mjs (Node 22+). Only an isolated DB and loopback webhook.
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
let httpStatus = 200;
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
const wh = require("../src/lib/webhook.ts");
const { checkAndNotifyOverdueParcels: check } = require("../src/lib/scheduler.ts");
after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
const now = new Date().toISOString();
function make(id, status = "in_transit", sent = now) {
  db.prepare(
    `insert into parcels(id,code,title,status,tracking_number,confirm_token,status_token,sent_at,shipping_fee,sender_name,recipient_dept,created_at,updated_at)
    values (?,?,?,?,?,?,?,?,38075,'ABC','XYZ',?,?)`
  ).run(id, id, id, status, "TN" + id, id, id, sent, now, now);
  return {
    parcelId: id,
    trackingNumber: "TN" + id,
    trackingVersion: 0,
    trackerId: "tracker" + id,
    checkedAt: now,
    milestone: "delivered",
    events: [],
  };
}
const row = (id) => db.prepare("select * from parcels where id=?").get(id);
const pending = (id) => track.listTrackingPending().some((x) => x.id === id);
test("QR first: both completed and partial receipts keep tracking, never cancelled", async () => {
  for (const status of ["confirmed", "partial", "cancelled"]) {
    const x = make(status, status);
    assert.equal(pending(status), status !== "cancelled");
    const result = await track.applyTrackingUpdate(x);
    assert.equal(result.changed, status !== "cancelled");
    assert.equal(pending(status), false);
    assert.equal(row(status).status, status);
  }
});
test("reject wrong shipment, stale generation or time, and never rewind a delivery", async () => {
  const x = make("guard");
  for (const bad of [
    { trackingNumber: "OLD" },
    { trackingVersion: 4 },
    { trackingNumber: "" },
    { checkedAt: "oops" },
  ]) {
    assert.equal((await track.applyTrackingUpdate({ ...x, ...bad })).changed, false);
  }
  assert.equal(track.listTrackingPending().find((p) => p.id === "guard").trackingVersion, 0);
  const a = { ...x, milestone: "in_transit", checkedAt: "2025-01-01T12:00:00Z" };
  await track.applyTrackingUpdate(a);
  assert.equal(
    (await track.applyTrackingUpdate({ ...x, checkedAt: "2025-01-01T11:00:00Z" })).changed,
    false
  );
  assert.equal((await track.applyTrackingUpdate({ ...x, trackerId: "other" })).changed, false);
  await track.applyTrackingUpdate(x);
  await track.applyTrackingUpdate({ ...a, checkedAt: new Date(Date.now() + 10).toISOString() });
  assert.equal(row("guard").tracking_milestone, "delivered");
});
const { NextRequest } = require("next/server");
db.prepare(
  `insert into users(id,username,display_name,password_hash,role,created_at,updated_at) values ('u','qa','Tester','','admin',?,?)`
).run(now, now);
const session = require("../src/lib/auth.ts").createSession("u");
async function edit(id, body) {
  const req = new NextRequest(`http://localhost/api/parcels/${id}`, {
    method: "PATCH",
    headers: { ["cookie"]: "ems_session=" + session },
    body: JSON.stringify(body),
  });
  return require("../src/app/api/parcels/[id]/route.ts").PATCH(req, {
    params: Promise.resolve({ id }),
  });
}
test("changing the number starts a new shipment; stale results after A-B-A are ignored", async () => {
  const x = make("edit");
  await track.applyTrackingUpdate(x);
  assert.equal((await edit("edit", { trackingNumber: "NEW" })).status, 200);
  const r = row("edit");
  assert.equal(r.tracking_milestone, "");
  assert.equal(r.tracking_tracker_id, "");
  assert.equal(r.tracking_checked_at, null);
  assert.equal(pending("edit"), true);
  await edit("edit", { trackingNumber: x.trackingNumber });
  assert.equal((await track.applyTrackingUpdate(x)).changed, false);
  assert.equal(row("edit").tracking_version, 2);
});
test("OCR calendar date is Vietnam local; invalid/future input rejected; EMA supersedes OCR", async () => {
  const x = make("OCR");
  const id = x.parcelId;
  await edit(id, { trackingNumber: "NEWOCR", sentDate: "2025-02-15" });
  assert.equal(Date.parse(row(id).sent_at), Date.parse("2025-02-15T00:00:00+07:00"));
  for (const sentDate of ["2025-02-29", "2050-01-01"])
    assert.equal((await edit(id, { sentDate })).status, 400);
  const event = {
    status: "EMA - Chấp nhận gửi (Posting / Collection)",
    milestone: "in_transit",
    datetime: "2025-02-14T13:12:05",
  };
  await track.applyTrackingUpdate({
    ...x,
    trackingNumber: "NEWOCR",
    trackingVersion: 1,
    events: [event],
  });
  assert.equal(Date.parse(row(id).sent_at), Date.parse(event.datetime + "+07:00"));
  db.prepare("update parcels set status='confirmed' where id=?").run(id);
});
test("one delivery per number with local dates, amount, parties, status link and conditional QR prompt", async () => {
  for (const status of ["confirmed", "partial", "in_transit"]) {
    const x = make("case" + status, status);
    const start = messages.length;
    x.events = [
      { status: "EMI - Phát thành công", milestone: "delivered", datetime: "2025-02-16T04:23:00Z" },
      {
        status: "EMA - Chấp nhận gửi",
        milestone: "in_transit",
        datetime: "2025-02-15T09:00:00+07:00",
      },
    ];
    await Promise.all([track.applyTrackingUpdate(x), track.applyTrackingUpdate(x)]);
    assert.equal(messages.length, start + 1);
    const m = messages.at(-1);
    assert.equal(m.event, "parcel.delivered");
    for (const text of [
      x.trackingNumber,
      "38.075",
      "₫",
      "15-02-2025",
      "ABC",
      "XYZ",
      "11:23",
      "16-02-2025",
      "/s/",
    ])
      assert.ok(m.summary_text.includes(text), text);
    assert.equal(m.summary_text.includes("QR"), status === "in_transit");
    assert.equal(m.summary_text.includes("/c/"), false);
    assert.equal(row(x.parcelId).status, status);
    assert.ok(!pending(x.parcelId));
    db.prepare("update parcels set status='confirmed' where id=?").run(x.parcelId);
  }
});
test("overdue failure is not success; bounded retry uses one id and closes only on ack", async () => {
  const id = "late";
  make(id, "in_transit", "2025-01-01T12:00:00Z");
  const start = messages.length;
  httpStatus = 503;
  const results = await Promise.all([check(), check()]);
  assert.equal(
    results.reduce((a, b) => a + b.notified, 0),
    0
  );
  assert.equal(row(id).overdue_notified_at, null);
  assert.equal(messages.length, start + 1);
  await check();
  assert.equal(messages.length, start + 1);
  const attempt = db.prepare("select id from webhook_deliveries where parcel_id=?").get(id);
  httpStatus = 200;
  await wh.retryPendingWebhooks(Date.now() + 3_600_000);
  assert.ok(row(id).overdue_notified_at);
  assert.equal(messages.length, start + 2);
  assert.equal(messages[start].delivery_id, messages.at(-1).delivery_id);
  assert.equal(await wh.retryWebhookDelivery(attempt.id), null);
  await check();
  assert.equal(messages.length, start + 2);
});
test("cancel stale reminders, resume if a deadline was extended, bound automatic retries", async () => {
  const id = "delayed";
  make(id, "in_transit", "2025-01-01T00:00:00Z");
  httpStatus = 503;
  const start = messages.length;
  await check();
  db.prepare("update parcels set sent_at=? where id=?").run(now, id);
  const tick = () => wh.retryPendingWebhooks(Date.now() + 3_600_000);
  await tick();
  assert.equal(messages.length, start + 1);
  db.prepare("update parcels set sent_at=? where id=?").run("2025-01-01T00:00:00Z", id);
  await check();
  assert.equal(messages.length, start + 2);
  db.prepare("update parcels set status='confirmed' where id=?").run(id);
  await tick();
  assert.equal(messages.length, start + 2);
  const y = make("bounded");
  await track.applyTrackingUpdate(y);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(messages.length, start + 6);
  httpStatus = 200;
  const last = db.prepare("select id from webhook_deliveries where parcel_id=?").get(y.parcelId);
  await Promise.all([wh.retryWebhookDelivery(last.id), tick(), wh.retryWebhookDelivery(last.id)]);
  assert.equal(messages.length, start + 7);
});
test("delivery and outbox commit together, even if queue insertion fails", async () => {
  const x = make("atomic");
  db.prepare(
    `CREATE TRIGGER fail_queue BEFORE INSERT ON notification_jobs BEGIN SELECT RAISE(ABORT,'queue offline'); END`
  ).run();
  try {
    await assert.rejects(track.applyTrackingUpdate(x), /queue offline/);
  } finally {
    db.prepare("DROP TRIGGER fail_queue").run();
  }
  assert.ok(pending("atomic"));
  await track.applyTrackingUpdate(x);
  assert.ok(!pending("atomic"));
});
test("same number re-photo cannot overwrite the verified posting date", async () => {
  const x = make("RESCAN");
  x.events = [
    {
      status: "EMA - Chấp nhận gửi",
      milestone: "in_transit",
      datetime: "2025-02-12T09:00:00+07:00",
    },
  ];
  await track.applyTrackingUpdate(x);
  await edit(x.parcelId, {
    trackingNumber: x.trackingNumber.toUpperCase(),
    sentDate: "2025-02-15",
  });
  assert.equal(Date.parse(row(x.parcelId).sent_at), Date.parse(x.events[0].datetime));
});
test("no false delivery when n8n returns default HTTP 200, and no stale prompt after confirmation", async () => {
  const x = make("ack");
  const start = messages.length;
  const original = process.env.WEBHOOK_URL;
  process.env.WEBHOOK_URL = original.replace("/hook", "/webhook/ems-tracker");
  const handler = server.listeners("request")[0];
  server.removeListener("request", handler);
  server.once("request", (req, res) => {
    req.resume();
    res.writeHead(200).end("Workflow was started");
  });
  await track.applyTrackingUpdate(x);
  server.on("request", handler);
  assert.equal(
    db.prepare("select status from webhook_deliveries where parcel_id=?").get("ack").status,
    "failed"
  );
  db.prepare("update parcels set status='confirmed' where id=?").run("ack");
  await wh.retryPendingWebhooks(Date.now() + 3_600_000);
  assert.equal(messages.length, start + 1);
  assert.ok(!messages.at(-1).summary_text.includes("QR"));
  process.env.WEBHOOK_URL = original;
});
test("confirmed before delivery: a stale queued reminder is never sent", async () => {
  const x = make("before", "in_transit", "2025-01-01T00:00:00Z");
  httpStatus = 503;
  const before = messages.length;
  await check();
  httpStatus = 200;
  db.prepare("update parcels set status='partial' where id=?").run(x.parcelId);
  await wh.retryPendingWebhooks(Date.now() + 3_600_000);
  assert.equal(messages.slice(before).filter((m) => m.parcel.id === x.parcelId).length, 1);
  assert.equal(row("before").overdue_notified_at, null);
});
test("a later notification failure for a replaced number cannot block a corrected delivery", async () => {
  const x = make("ABA");
  httpStatus = 503;
  await track.applyTrackingUpdate(x);
  const initial = messages.at(-1);
  await edit("ABA", { trackingNumber: "OTHER" });
  httpStatus = 200;
  await wh.retryPendingWebhooks(Date.now() + 3_600_000);
  assert.equal(messages.at(-1).delivery_id, initial.delivery_id);
  await edit("ABA", { trackingNumber: "TNABA" });
  const before = messages.length;
  await track.applyTrackingUpdate({ ...x, trackingVersion: 2 });
  assert.equal(messages.length, before + 1);
  assert.equal(messages.at(-1).delivery_id, initial.delivery_id);
});
test("pin Ship24 owner, reject cross-account results and reset on number change", async () => {
  const x = make("owner");
  const get = () => track.listTrackingPending(50).find((p) => p.id === x.parcelId);
  assert.equal(get().trackingAccount, "");
  assert.equal(
    (await track.applyTrackingUpdate({ ...x, trackingAccount: "unknown" })).ignored,
    "wrong_shipment"
  );
  const result = await track.applyTrackingUpdate({
    ...x,
    trackingAccount: "backup",
    milestone: "in_transit",
  });
  assert.equal(result.changed, true);
  assert.equal(get().trackingAccount, "backup");
  assert.equal(
    (
      await track.applyTrackingUpdate({
        ...x,
        checkedAt: new Date(Date.now() + 5000).toISOString(),
      })
    ).ignored,
    "wrong_shipment"
  );
  await edit("owner", { trackingNumber: "DIFFERENT" });
  assert.equal(get().trackingAccount, "");
  const old = make("old");
  await track.applyTrackingUpdate({ ...old, milestone: "pending" });
  assert.equal(row("old").tracking_account, "primary");
});
test("claim before registration: isolate overlapping batches, retries and ambiguous responses", async () => {
  const x = make("claim");
  const req = { ...x, trackerId: "", trackingAccount: "primary", action: "claim", attempt: "run1" };
  process.env.TRACKING_API_KEY = crypto.randomUUID();
  async function post(body) {
    const res = await require("../src/app/api/integrations/tracking/update/route.ts").POST(
      new NextRequest("http://localhost/", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "X-Api-Key": process.env.TRACKING_API_KEY },
      })
    );
    return res.json();
  }
  assert.equal((await post(req)).claimed, true);
  assert.equal((await post({ ...req, attempt: "run2" })).claimed, false);
  assert.equal((await post({ ...req, action: "reject", attempt: "run2" })).released, false);
  db.prepare("update parcels set tracking_lease_until=0 where id=?").run("claim");
  assert.equal((await post({ ...req, attempt: "run2", trackingAccount: "backup" })).claimed, false);
  assert.equal((await post({ ...req, attempt: "run2" })).claimed, true);
  assert.equal((await post({ ...req, attempt: "run2", action: "reject" })).released, false);
  assert.equal((await post({ ...x, trackingAccount: "backup" })).result.ignored, "wrong_shipment");
  const y = make("rejected");
  const first = { ...req, parcelId: y.parcelId, trackingNumber: y.trackingNumber };
  assert.equal((await post(first)).claimed, true);
  assert.equal((await post({ ...first, action: "reject" })).released, true);
  assert.equal((await post({ ...first, trackingAccount: "backup" })).claimed, true);
  assert.equal(
    (await post({ ...y, trackingAccount: "backup", milestone: "pending" })).result.changed,
    true
  );
  assert.equal(
    (await post({ ...first, action: "reject", trackingAccount: "backup" })).released,
    false
  );
  assert.equal(row("rejected").tracking_account, "backup");
});
test("admin sees only active sync failures; QR stays separate and recovery clears warning", async () => {
  const x = make("issue");
  const body = { ...x, action: "issue", issue: "accounts", trackingAccount: "", trackerId: "" };
  process.env.TRACKING_API_KEY = crypto.randomUUID();
  const res = await require("../src/app/api/integrations/tracking/update/route.ts").POST(
    new NextRequest("http://localhost/", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "X-Api-Key": process.env.TRACKING_API_KEY },
    })
  );
  assert.equal(res.status, 200);
  assert.equal(row("issue").tracking_milestone, "");
  assert.equal(track.trackingWarnings("staff"), null);
  assert.equal(track.trackingWarnings("admin").accounts, 1);
  await track.applyTrackingUpdate({ ...x, trackingAccount: "primary", milestone: "in_transit" });
  assert.equal(track.trackingWarnings("admin"), null);
});
test("a full window of trackers does not starve new numbers or other accounts", async () => {
  const x = make("windowNew");
  const existing = make("windowExisting");
  db.prepare("UPDATE parcels SET status='cancelled' WHERE id NOT IN (?,?)").run(
    x.parcelId,
    existing.parcelId
  );
  await track.applyTrackingUpdate({ ...existing, trackingAccount: "backup", milestone: "pending" });
  assert.equal(track.listTrackingPending(1)[0].id, x.parcelId);
  track.reportTrackingIssue(x.parcelId, x.trackingNumber, 0, "accounts", new Date().toISOString());
  assert.equal(track.listTrackingPending(1)[0].id, existing.parcelId);
});
test("third Ship24 account is accepted by the API and stored on the parcel", async () => {
  const x = make("third");
  assert.equal(
    (await track.applyTrackingUpdate({ ...x, trackingAccount: "backup3", milestone: "in_transit" })).ignored,
    "wrong_shipment"
  );
  const res = await track.applyTrackingUpdate({ ...x, trackingAccount: "backup2", milestone: "in_transit" });
  assert.equal(res.changed, true);
  assert.equal(row("third").tracking_account, "backup2");
  assert.equal(track.listTrackingPending(50).find((v) => v.id === x.parcelId).trackingAccount, "backup2");

  process.env.TRACKING_API_KEY = crypto.randomUUID();
  const post = async (body) => {
    const r = await require("../src/app/api/integrations/tracking/update/route.ts").POST(
      new NextRequest("http://localhost/", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "X-Api-Key": process.env.TRACKING_API_KEY },
      })
    );
    return { status: r.status, body: await r.json() };
  };
  const y = make("third-claim");
  const claim = { ...y, trackerId: "", trackingAccount: "backup2", action: "claim", attempt: "run1" };
  assert.equal((await post(claim)).body.claimed, true);
  assert.equal((await post({ ...claim, trackingAccount: "backup3", attempt: "run2" })).status, 400);
  assert.equal(row("third-claim").tracking_account, "backup2");
  assert.equal((await post({ ...claim, action: "reject", attempt: "run1" })).body.released, true);
  assert.equal(row("third-claim").tracking_account, "");
});
async function createNumber(trackingNumber, login = session) {
  return require("../src/app/api/parcels/route.ts").POST(
    new NextRequest("http://localhost/api/parcels", {
      method: "POST",
      headers: { ["cookie"]: "ems_session=" + login },
      body: JSON.stringify({ title: "New", items: [{ title: "Test" }], trackingNumber }),
    })
  );
}

test("a normalized number belongs to one parcel even after backup2 registration", async () => {
  const x = make("UNIQUE");
  await track.applyTrackingUpdate({ ...x, trackingAccount: "backup2", milestone: "in_transit" });
  const before = row(x.parcelId);
  const count = () => db.prepare("SELECT count(*) n FROM parcels").get().n;
  const n = count();
  const res = await createNumber(" tn uni\tque ");
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /hồ sơ UNIQUE/);
  assert.equal(count(), n);
  assert.equal((await edit(x.parcelId, { trackingNumber: "tn unique" })).status, 200);
  assert.equal(row(x.parcelId).tracking_account, "backup2");
  assert.equal(row(x.parcelId).tracking_version, before.tracking_version);
  assert.equal(row(x.parcelId).tracking_tracker_id, before.tracking_tracker_id);
  assert.equal((await createNumber("")).status, 201);
  assert.equal((await createNumber("  ")).status, 201);
});
test("duplicate edit rolls back content and owner; SQLite also protects bypass writes", async () => {
  make("EXISTING", "confirmed");
  const y = make("TARGET");
  await track.applyTrackingUpdate({ ...y, trackingAccount: "backup", milestone: "pending" });
  const before = row(y.parcelId);
  const res = await edit(y.parcelId, { trackingNumber: "tnexisting", title: "Do not save" });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /hồ sơ EXISTING/);
  assert.deepEqual(row(y.parcelId), before);
  assert.throws(
    () => db.prepare("UPDATE parcels SET tracking_number=? WHERE id=?").run(" tn existing ", y.parcelId),
    /UNIQUE constraint failed/
  );
});
test("only admin detail exposes the owner; conflict messages respect access", async () => {
  const x = make("PRIVATE");
  await track.applyTrackingUpdate({ ...x, trackingAccount: "backup2", milestone: "pending" });
  const detail = async (login) => {
    const res = await require("../src/app/api/parcels/[id]/route.ts").GET(
      new NextRequest("http://localhost/api/parcels/PRIVATE", {
        headers: { ["cookie"]: "ems_session=" + login },
      }),
      { params: Promise.resolve({ id: x.parcelId }) }
    );
    assert.equal(res.status, 200);
    return (await res.json()).parcel;
  };
  assert.equal((await detail(session)).trackingAccount, "backup2");
  for (const role of ["staff", "office"]) {
    db.prepare(
      `insert into users(id,username,display_name,password_hash,role,created_at,updated_at)
       values (?,?,?,'',?,?,?)`
    ).run(role, role, role, role, now, now);
    const login = require("../src/lib/auth.ts").createSession(role);
    const res = await createNumber(x.trackingNumber, login);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.includes("PRIVATE"), role === "office");
    if (role === "office") assert.equal("trackingAccount" in (await detail(login)), false);
  }
  const same = await edit(x.parcelId, { trackingNumber: "tn private" });
  assert.equal((await same.json()).parcel.trackingAccount, "backup2");
  const changed = await edit(x.parcelId, { trackingNumber: "OTHER-PRIVATE" });
  assert.equal((await changed.json()).parcel.trackingAccount, "");
});
