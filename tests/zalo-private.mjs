// Real NextRequest, temporary SQLite and uploads. Network boundaries are fixture-only.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "zalo-private-"));
const key = crypto.randomUUID();
Object.assign(process.env, {
  DATABASE_PATH: join(dir, "test.db"), UPLOAD_DIR: join(dir, "uploads"),
  APP_URL: "http://localhost", WEBHOOK_SECRET: "", WEBHOOK_URL: "",
  ZALO_EMS_API_KEY: key, ZALO_EMS_GROUP_ID: "station",
  OCR_API_BASE: "https://ocr.invalid/v1", OCR_MODEL: "mock", OCR_API_KEY: "fake-ocr-key",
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
const { NextRequest } = require("next/server");
const station = { action: "otp", chatType: "GROUP", chatId: "station", senderId: "alice" };
const dm = { chatType: "PRIVATE", chatId: "dm-1", senderId: "alice" };
const silent = { silent: true };
const calls = [];
const originalFetch = globalThis.fetch;
const now = Date.now;
let clock;
Date.now = () => clock;
beforeEach(() => {
  clock = now();
  process.env.ZALO_EMS_GROUP_ID = "station";
  db.exec("DELETE FROM zalo_ems_private; DELETE FROM parcels");
  calls.length = 0;
  globalThis.fetch = async (...args) => { calls.push(args); throw new Error("unexpected network"); };
});
after(() => {
  globalThis.fetch = originalFetch;
  Date.now = now;
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
async function send(body, auth = key, status = 200) {
  const req = new NextRequest("http://localhost/api/integrations/zalo/private", {
    method: "POST", headers: { "X-Api-Key": auth },
    body: JSON.stringify({ messageId: crypto.randomUUID(), ...body }),
  });
  const response = await require("../src/app/api/integrations/zalo/private/route.ts").POST(req);
  assert.equal(response.status, status);
  if (status === 200) assert.equal(response.headers.get("cache-control"), "no-store");
  return response.json();
}
async function issue(body = station) {
  const reply = await send(body);
  assert.deepEqual(Object.keys(reply), ["text"]);
  assert.match(reply.text, /\b\d{6}\b.*5 phút/s);
  return reply.text.match(/\b\d{6}\b/)[0];
}

test("only authenticated station OTP commands issue a code; events are single use", async () => {
  assert.deepEqual(await send(station, "wrong", 401), silent);
  for (const bad of [{ chatId: "elsewhere" }, { senderId: "" }, { senderId: 42 },
    { chatType: "PRIVATE" }, { messageId: "" }, { unexpected: true }, { action: "photo" }]) {
    assert.deepEqual(await send({ ...station, ...bad }), silent);
  }
  assert.equal(db.prepare("SELECT count(*) FROM zalo_ems_private").pluck().get(), 0);
  const event = { ...station, messageId: "event" };
  await issue(event);
  clock += 360_000;
  assert.deepEqual(await send(event), silent);
  assert.deepEqual(calls, []);
});
const verify = (code, overrides) => send({ ...dm, action: "verify", code, ...overrides });
const photoUrl = "https://photo.zdn.vn/receipt.jpeg?private=secret";
const photo = (overrides) => send({ ...dm, action: "photo", photoUrl, ...overrides });
async function authorize(senderId = dm.senderId) {
  const code = await issue({ ...station, senderId });
  assert.match((await verify(code, { senderId })).text, /1 ảnh.*15 phút/s);
  return code;
}

test("OTP is bound to station + sender, single use, expires in five minutes", async () => {
  const code = await issue();
  assert.deepEqual(await send(station), silent);
  assert.doesNotMatch((await verify(code, { senderId: "bob" })).text, /15 phút/);
  process.env.ZALO_EMS_GROUP_ID = "other";
  assert.doesNotMatch((await verify(code)).text, /15 phút/);
  process.env.ZALO_EMS_GROUP_ID = "station";
  assert.match((await verify(code)).text, /1 ảnh.*15 phút/s);
  assert.doesNotMatch((await verify(code)).text, /15 phút/);
  const bob = { senderId: "bob" };
  const expired = await issue({ ...station, ...bob });
  clock += 300_000;
  assert.doesNotMatch((await verify(expired, bob)).text, /15 phút/);
  await photo(bob);
  await photo({ chatId: "dm-other" });
  clock += 600_000;
  assert.match((await photo()).text, /@Bot Auto TUH ems otp/);
  assert.deepEqual(calls, []);
});

test("typos, forged codes, and rotating DM ids do not evade per-sender limits", async () => {
  const code = await issue();
  for (const bad of [123456, "", code + " ", code + "0"]) assert.deepEqual(await verify(bad), silent);
  for (let i = 0; i < 5; i++) await verify("000000", { chatId: `dm-${i}` });
  assert.match((await verify(code)).text, /quá nhiều/);
  await photo();
  assert.deepEqual(calls, []);
  await authorize("bob");
  for (let i = 0; i < 4; i++) {
    clock += 60_000;
    await issue();
  }
  clock += 60_000;
  assert.deepEqual(await send(station), silent);
});
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const fields = {
  trackingNumber: "ee 123456789vn", carrier: "EMS", shippingFee: "27.000đ", sentDate: "02/01/2024",
  senderName: "An", recipientName: "Bình", senderPhone: "0900000000", recipientAddress: "private address", notes: "secret notes",
};
function fixtures(value = fields) {
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init]);
    if (String(url) === photoUrl) return new Response(jpeg, { headers: { "Content-Type": "image/jpeg" } });
    if (String(url) !== "https://ocr.invalid/v1/chat/completions") throw Error("unexpected URL");
    return Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
  };
}

test("shared label OCR uses configured gateway with image bytes, normalizes and does not follow redirects", async () => {
  fixtures();
  const { readLabel } = require("../src/lib/label-ocr.ts");
  const result = await readLabel(jpeg, "image/jpeg");
  assert.equal(result.model, "mock");
  assert.equal(result.fields.trackingNumber, "EE123456789VN");
  assert.equal(result.fields.shippingFee, 27000);
  assert.equal(result.fields.sentDate, "2024-01-02");
  assert.equal(result.fields.senderPhone, fields.senderPhone);
  const [[, init]] = calls;
  assert.equal(init.redirect, "error");
  assert.ok(init.signal);
  assert.equal(JSON.parse(init.body).messages[0].content[1].image_url.url, `data:image/jpeg;base64,${jpeg.toString("base64")}`);
  globalThis.fetch = async () => new Response("secret notes", { status: 500 });
  await assert.rejects(readLabel(jpeg, "image/jpeg"), err => !String(err).includes("secret notes"));
});
test("web OCR keeps session protection and parsed fields, never exposes provider errors", async () => {
  const { POST } = require("../src/app/api/ocr/shipping-label/route.ts");
  db.exec(`INSERT INTO users(id,username,display_name,password_hash,created_at,updated_at)
    VALUES ('qa','qa','qa','unused',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
  const token = require("../src/lib/auth.ts").createSession("qa");
  const form = new FormData();
  form.set("file", new File([jpeg], "test.jpeg", { type: "image/jpeg" }));
  const post = (cookie) => POST(new NextRequest("http://localhost/", {
    method: "POST", body: form, headers: { ["Cookie"]: `ems_session=${cookie}` },
  }));
  fixtures();
  assert.equal((await post("invalid")).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await (await post(token)).json()).fields.recipientAddress, fields.recipientAddress);
  globalThis.fetch = async () => new Response("secret notes", { status: 500 });
  const failure = await post(token);
  assert.equal(failure.status, 502);
  assert.doesNotMatch(await failure.text(), /secret notes/);
});

test("CDN downloader rejects non-Zalo URLs before fetch and checks status, stream size and magic before OCR", async () => {
  const { downloadPhoto } = require("../src/lib/zalo-private-photo.ts");
  for (const url of ["invalid", "http://a.zdn.vn/p", "https://zdn.vn.bad.test", "https://localhost",
    "https://notzdn.vn", "https://a.zalo.me:8443", "https://a.zalo.me" + "@127.0.0.1", "https://auth@a.zaloapp.com"]) {
    await assert.rejects(downloadPhoto(url));
  }
  assert.deepEqual(calls, []);
  const headers = { "content-type": "image/jpeg" };
  const limit = 5 * 1024 * 1024;
  let cancelled = false;
  const oversized = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
    cancel() { cancelled = true; },
  });
  for (const response of [new Response(jpeg, { status: 302, headers }),
    new Response(jpeg, { headers: { ...headers, "content-length": String(limit + 1) } }),
    new Response(jpeg, { headers: { "content-type": "text/html" } }),
    new Response(jpeg, { headers: { "content-type": "image/png" } }),
    new Response("not jpeg", { headers }), new Response(oversized, { headers })]) {
    globalThis.fetch = async () => response;
    await assert.rejects(downloadPhoto(photoUrl));
  }
  assert.ok(cancelled);
  fixtures();
  assert.deepEqual(await downloadPhoto(photoUrl), { buffer: jpeg, mime: "image/jpeg" });
  const [[, init]] = calls;
  assert.equal(init.redirect, "error");
  assert.ok(init.signal);
  assert.equal(init.cache, "no-store");
  assert.equal(new Headers(init.headers).has("Authorization"), false);
});
const proposals = () => db.prepare("SELECT * FROM zalo_ems_private WHERE image IS NOT NULL").all();
const parcels = () => db.prepare("SELECT * FROM parcels").all();
function previewCode(reply) {
  assert.deepEqual(Object.keys(reply), ["text"]);
  assert.match(reply.text, /EE123456789VN/);
  assert.match(reply.text, /10 phút/);
  assert.match(reply.text, /nhóm Đài/);
  assert.doesNotMatch(reply.text, /0900000000|secret|address|fake-ocr-key|An|Bình|zdn/);
  const code = reply.text.match(/xác nhận ([A-F0-9]{6})\b/)?.[1];
  assert.ok(code && reply.text.includes(`hủy ${code}`));
  return code;
}

test("Zalo CDN binary or absent content type: decode actual image, not URL suffix; reject invalid data", async () => {
  const sharp = require("sharp");
  const { downloadPhoto } = require("../src/lib/zalo-private-photo.ts");
  const png = await sharp({create:{width:320,height:160,channels:3,background:"white"}}).png().toBuffer();
  for(const headers of [{"content-type":"application/octet-stream"},{}, {"content-type":"binary/octet-stream"}]) {
    globalThis.fetch = async () => new Response(png,{headers});
    const loaded = await downloadPhoto(photoUrl);
    assert.equal(loaded.mime,"image/png");
    assert.deepEqual(loaded.buffer,png);
    for(const invalid of [jpeg, Buffer.from("<html>not photo</html>"),png.subarray(0,48)]) {
      globalThis.fetch = async () => new Response(invalid,{headers});
      await assert.rejects(downloadPhoto(photoUrl));
    }
  }
  await authorize();
  globalThis.fetch = async (url,o) => {
    if(String(url)===photoUrl)return new Response(png,{headers:{"content-type":"application/octet-stream"}});
    assert.equal(String(url),"https://ocr.invalid/v1/chat/completions");
    assert.ok(JSON.parse(o.body).messages[0].content[1].image_url.url.startsWith("data:image/png;base64,"));
    return Response.json({choices:[{message:{content:JSON.stringify(fields)}}]});
  };
  previewCode(await photo());
  assert.equal(parcels().length,0);
});

test("private failure distinguishes CDN, size and OCR without disclosing signed links; spent grants are cleared", async () => {
  for (const [status, headers, result] of [
    [403, {}, /CDN-403/], [200, {"content-type":"text/html"}, /IMG-TYPE/],
    [200, {"content-type":"image/jpeg", "content-length":String(6*1024*1024)}, /5 MB/],
    [200, {"content-type":"image/jpeg"}, /OCR-FAIL/],
  ]) {
    await authorize();
    globalThis.fetch = async url => {
      if (String(url)===photoUrl) return new Response(jpeg,{status,headers});
      throw Error("private content secret");
    };
    const {text} = await photo();
    assert.match(text, result);
    assert.match(text, /@Bot Auto TUH ems otp/);
    assert.doesNotMatch(text, /secret|https|zdn|private content/);
    assert.equal(db.prepare("SELECT count(*) FROM zalo_ems_private WHERE kind IN ('grant','processing','proposal')").pluck().get(),0);
    assert.equal(parcels().length,0);
    clock += 60_000;
  }
});

test("one authorized photo wins; only a private minimal proposal is staged", async () => {
  fixtures();
  const denied = { messageId: "denied-photo" };
  await photo(denied);
  await authorize();
  assert.deepEqual(await photo(denied), silent);
  await photo({ senderId: "bob" });
  await photo({ chatId: "other" });
  assert.deepEqual(await photo({ chatId: "station", chatType: "GROUP" }), silent);
  assert.deepEqual(calls, []);
  const event = { messageId: "one-photo" };
  const [first, second] = await Promise.all([photo(event), photo()]);
  previewCode(first);
  assert.doesNotMatch(second.text, /xác nhận/);
  assert.deepEqual(await photo(event), silent);
  assert.equal(calls.length, 2);
  assert.equal(parcels().length, 0);
  const [row] = proposals();
  assert.deepEqual(row.image, jpeg);
  assert.doesNotMatch(row.payload, /0900000000|secret|address|fake-ocr-key|zdn|alice|dm-1/);
  assert.equal(row.expires, clock + 600_000);
});

test("failed download or illegible number consumes the grant without persisting or disclosing raw data", async () => {
  await authorize();
  const failed = await photo({ photoUrl: "https://example.org/secret" });
  assert.match(failed.text, /@Bot Auto TUH ems otp/);
  await photo();
  assert.deepEqual(calls, []);
  clock += 60_000;
  await authorize();
  fixtures({ ...fields, trackingNumber: "SECRET" });
  assert.doesNotMatch((await photo()).text, /secret|xác nhận|zdn/i);
  await photo();
  assert.equal(calls.length, 2);
  assert.deepEqual(proposals(), []);
});
const decide = (code, overrides) => send({ ...dm, action: "confirm", code, ...overrides });
async function propose() {
  fixtures();
  await authorize();
  return previewCode(await photo());
}
const incorrect = code => code === "000000" ? "FFFFFF" : "000000";

test("exact private confirmation creates once with real file + watch; duplicate returns no parcel metadata", async () => {
  const code = await propose();
  for (const bad of [code + "F", "ZZZZZZ", code + " ", code.slice(1)]) {
    assert.deepEqual(await decide(bad), silent);
  }
  await decide(code, { chatId: "someone-else" });
  await decide(code, { senderId: "bob" });
  await decide(incorrect(code));
  await decide(code, { chatType: "GROUP", chatId: "station" });
  assert.deepEqual(parcels(), []);
  const event = { messageId: "final-confirm" };
  assert.match((await decide(code.toLowerCase(), event)).text, /Đã tạo/);
  assert.deepEqual(await decide(code, event), silent);
  await decide(code);
  assert.deepEqual(proposals(), []);
  const [parcel] = parcels();
  assert.equal(parcel.tracking_only, 1);
  assert.equal(parcel.tracking_number, "EE123456789VN");
  assert.equal(parcel.sender_name, fields.senderName);
  assert.equal(parcel.recipient_contact, fields.recipientName);
  assert.equal(parcel.shipping_fee, 27000);
  assert.equal(parcel.sent_at, "2024-01-02T00:00:00+07:00");
  const file = db.prepare("SELECT * FROM attachments WHERE parcel_id=?").get(parcel.id);
  assert.equal(file.kind, "shipping_receipt");
  assert.deepEqual(readFileSync(join(dir, "uploads", file.storage_filename)), jpeg);
  clock += 60_000;
  const second = await propose();
  const duplicate = await decide(second);
  assert.match(duplicate.text, /đã có/i);
  assert.ok(!duplicate.text.includes(parcel.code) && !duplicate.text.includes(parcel.status_token));
  assert.equal(parcels().length, 1);
  assert.equal(readdirSync(join(dir, "uploads")).length, 1);
  assert.deepEqual(proposals(), []);
});

test("cancel requires matching owner, chat and code, then discards the full proposal", async () => {
  const code = await propose();
  for (const bad of [{ chatId: "another" }, { senderId: "bob" }, { code: incorrect(code) }]) {
    await decide(code, { action: "cancel", ...bad });
    assert.equal(proposals().length, 1);
  }
  assert.match((await decide(code.toLowerCase(), { action: "cancel" })).text, /Đã hủy/);
  assert.deepEqual(proposals(), []);
  await decide(code);
  assert.deepEqual(parcels(), []);
});

test("expired and brute-forced proposals cannot be confirmed", async () => {
  const first = await propose();
  clock += 600_000;
  await decide(first);
  assert.deepEqual(parcels(), []);
  const second = await propose();
  for (let i = 0; i < 5; i++) await decide(incorrect(second));
  await decide(second);
  assert.deepEqual(parcels(), []);
});

test("attachment failure rolls back confirmation, removes orphan, allows explicit retry", async () => {
  const code = await propose();
  const list = () => readdirSync(dir).includes("uploads") ? readdirSync(join(dir, "uploads")) : [];
  const before = list();
  db.exec(`CREATE TRIGGER fail_photo BEFORE INSERT ON attachments
    BEGIN SELECT RAISE(ABORT, 'private-error'); END`);
  try {
    const failed = await decide(code, { messageId: "save-failed" });
    assert.match(failed.text, /thử lại/i);
    assert.doesNotMatch(failed.text, /private-error/);
    assert.deepEqual(parcels(), []);
    assert.deepEqual(list(), before);
    assert.equal(proposals().length, 1);
  } finally {
    db.exec("DROP TRIGGER fail_photo");
  }
  assert.deepEqual(await decide(code, { messageId: "save-failed" }), silent);
  assert.match((await decide(code)).text, /Đã tạo/);
  assert.equal(parcels().length, 1);
});
test("a delayed OCR response cannot replace a newer OTP", async () => {
  await authorize();
  fixtures();
  const respond = globalThis.fetch;
  let replacement;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://ocr.invalid/")) {
      clock += 60_000;
      replacement = await issue();
    }
    return respond(url, init);
  };
  assert.deepEqual(await photo(), silent);
  assert.deepEqual(proposals(), []);
  assert.match((await verify(replacement)).text, /1 ảnh/);
});
