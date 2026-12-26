import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { fallback } from "../ops/ship24-fallback.mjs";
import { tracking } from "../ops/ems-workflows.mjs";
const stub = (name) => ({
  id: name,
  name,
  parameters: { options: {} },
  position: [0, 0],
  credentials: { httpHeaderAuth: { id: "original" } },
});
const original = () =>
  tracking({
    nodes: [
      "Get Pending Parcels",
      "Plan Requests",
      "Ship24 Track",
      "Map Results",
      "Update EMS Tracker",
      "Ship24 Quota",
    ].map(stub),
    connections: { "Get Pending Parcels": { main: [[{ node: "Ship24 Quota" }]] } },
  });
const backup = { name: "Backup", id: "second" };
const backup2 = { name: "Backup 2", id: "third" };
const creds = [backup, backup2];
const parcel = (id, trackingAccount = "", trackerId = "") => ({
  id,
  trackingVersion: 1,
  trackingNumber: "TN" + id,
  trackingAccount,
  trackerId,
});
const ready = [parcel("1", "primary", "aa"), parcel("2", "backup", "bb"), parcel("3")];
const quota = (n) => ({
  statusCode: 200,
  body: { data: { quotas: [{ plan: { type: "per-shipment" }, quota: { remaining: n } }] } },
});
const denied = (statusCode = 403, code = "permission_denied") => ({
  statusCode,
  body: { errors: [{ code }] },
});
function code(w, name, items, prior = {}) {
  const node = w.nodes.find((n) => n.name === name);
  assert.ok(node, name);
  const bind = (xs) => ({ first: () => xs[0], all: () => xs });
  return Array.from(
    runInNewContext(
      `(function(){${node.parameters.jsCode}})()`,
      { $input: bind(items), $: (n) => bind(prior[n]), $execution: { id: "test" } },
      { timeout: 500 }
    )
  );
}
const pack = (json) => ({ json });
test("pinned reads stay with their owner; new registrations prefer primary", async () => {
  const wf = fallback(original(), creds);
  const input = [pack({ parcels: ready })];
  assert.deepEqual(
    code(wf, "Read primary", input).map((x) => x.json.parcelId),
    ["1"]
  );
  assert.deepEqual(
    code(wf, "Read backup", input).map((x) => x.json.parcelId),
    ["2"]
  );
  const fresh = code(wf, "New shipments", input);
  assert.deepEqual(
    fresh.map((p) => p.json.parcelId),
    ["3"]
  );
  const plan = (q) => code(wf, "Budget primary", [pack(q)], { "New shipments": fresh })[0].json;
  assert.equal(plan(quota(1)).action, "claim");
  assert.equal(plan(quota(0)).issue, "quota");
  assert.equal(plan(denied()).action, "fallback");
  assert.equal(plan(denied(401)).action, "fallback");
  assert.equal(plan(denied(403, "quota_limit_reached")).issue, "quota");
  assert.equal(plan(denied(429)).action, "issue");
});
const wf = fallback(original(), creds);
function result(p, status = "delivered") {
  return {
    json: {
      statusCode: 200,
      body: {
        data: {
          trackings: [
            {
              tracker: { trackingNumber: p.trackingNumber, trackerId: p.trackerId || "new" },
              shipment: { statusMilestone: status },
              events: [],
            },
          ],
        },
      },
    },
  };
}
test("POST denial releases only the correct claim; pinned reads, timeouts and bad responses never fall back", () => {
  const fresh = code(wf, "New shipments", [pack({ parcels: [parcel("3"), parcel("4")] })]);
  const plans = code(wf, "Budget primary", [pack(quota(2))], { "New shipments": fresh });
  const mapped = (responses) =>
    code(wf, "Registration results primary", responses, { "Register primary": plans });
  const good = result(plans[1].json);
  good.pairedItem = { item: 1 };
  const bad = { json: denied(), pairedItem: { item: 0 } };
  const out = mapped([good, bad]);
  assert.equal(out.find((x) => x.json.parcelId === "3").json.action, "reject");
  assert.equal(out.find((x) => x.json.parcelId === "4").json.milestone, "delivered");
  for (const r of [denied(429), denied(500), { error: "timeout" }, { statusCode: 201, body: {} }]) {
    assert.ok(mapped([pack(r)]).every((p) => p.json.action === "issue"));
  }
  const p = ready[1];
  const reads = code(wf, "Read backup", [pack({ parcels: [p] })]);
  const map = (r) => code(wf, "Lookup results backup", [r], { "Read backup": reads })[0].json;
  assert.equal(map(pack(denied())).action, "issue");
  assert.equal(map(result(p)).trackingAccount, "backup");
  assert.equal(map(result({ ...p, trackerId: "wrong" })).action, "issue");
});
// Walk the transformed graph: only external HTTP calls are simulated.
function simulate(parcels, override = () => null, w = wf) {
  const prior = {},
    calls = [],
    writes = [];
  function visit(name, items) {
    if (!items.length) return;
    const n = w.nodes.find((x) => x.name === name);
    let out;
    if (n.parameters.jsCode) out = code(w, name, items, prior);
    else if (name === "Get Pending Parcels") out = [pack({ parcels })];
    else
      out = items.map(({ json: p }, item) => {
        const owner = n.credentials?.httpBearerAuth
          ? n.credentials.httpBearerAuth.id === backup2.id
            ? "backup2"
            : "backup"
          : "primary";
        const kind = name.startsWith("Quota")
          ? "quota"
          : name.startsWith("Lookup ") || name.startsWith("Create ")
            ? "ship"
            : "ems";
        const call = { owner, kind, p, name };
        calls.push(call);
        if (kind === "ems") writes.push(p);
        const json =
          override(call) ??
          (kind === "quota"
            ? quota(9)
            : kind === "ship"
              ? result(p).json
              : { parcelId: p.parcelId, claimed: true, released: true, ok: true });
        return { json, pairedItem: { item } };
      });
    prior[name] = out;
    for (const edge of w.connections[name]?.main[0] || []) visit(edge.node, out);
  }
  visit("Get Pending Parcels", [pack({})]);
  return {
    writes,
    calls,
    ship: calls.filter((c) => c.kind === "ship").map((c) => c.owner + ":" + c.p.parcelId),
  };
}
test("walk both account paths without double sending; no credentials on unrelated nodes", () => {
  const normal = simulate(ready);
  assert.deepEqual(normal.ship.sort(), ["backup:2", "primary:1", "primary:3"]);
  assert.equal(normal.calls.filter((x) => x.kind === "quota").length, 1);
  assert.equal(simulate([]).calls.length, 0);
  for (const point of ["quota", "ship"]) {
    const trial = simulate([parcel("4")], (c) =>
      c.kind === point && c.owner === "primary" ? denied() : null
    );
    assert.equal(trial.ship.at(-1), "backup:4");
    assert.equal(trial.writes.at(-1).trackingAccount, "backup");
    assert.equal(trial.writes.at(-1).action, "update");
  }
  const mixed = simulate([parcel("5"), parcel("6")], (c) =>
    c.kind === "ship" && c.owner === "primary" && c.p.parcelId === "6" ? denied() : null
  );
  assert.deepEqual(mixed.ship, ["primary:5", "primary:6", "backup:6"]);
  assert.equal(
    simulate([parcel("7")], (c) => (c.kind === "ems" ? { claimed: false } : null)).ship.length,
    0
  );
  assert.equal(
    simulate([parcel("8")], (c) => (c.kind === "quota" ? denied(401) : null)).writes.at(-1).issue,
    "accounts"
  );
  assert.deepEqual(simulate([parcel("9", "backup")]).ship, ["backup:9"]);
  assert.deepEqual(
    simulate([parcel("9", "primary")], (c) => (c.kind === "ship" ? denied() : null)).ship,
    ["primary:9"]
  );
  assert.deepEqual(
    simulate([parcel("9")], (c) => (c.kind === "ship" ? denied(403, "quota_limit_reached") : null))
      .ship,
    ["primary:9"]
  );
  assert.equal(
    simulate([parcel("8")], (c) => (c.kind === "ship" ? denied() : null)).writes.at(-1).action,
    "issue"
  );
});
for (const point of ["quota", "ship"]) {
  test(`422 no_active_subscription at ${point} reports a dashboard issue without backup calls`, () => {
    const { calls, writes } = simulate([parcel("8")], (c) =>
      c.owner === "primary" && c.kind === point ? denied(422, "no_active_subscription") : null
    );
    assert.equal(calls.filter((c) => c.owner === "backup").length, 0);
    assert.deepEqual(
      writes.map((p) => p.action),
      point === "quota" ? ["issue"] : ["claim", "reject", "issue"]
    );
    assert.equal(writes.at(-1).issue, "sync");
  });
}
test("avoid losing a denied POST on non-JSON 403, do not switch on quota/timeout, preserve a pending tracker", () => {
  const p = parcel("8");
  const fail = simulate([p], (c) =>
    c.owner === "primary" && c.kind === "ship" ? { statusCode: 403, body: "Forbidden" } : null
  );
  assert.equal(fail.ship.at(-1), "backup:8");
  for (const n of wf.nodes.filter(
    (x) =>
      x.name.startsWith("Create ") ||
      x.name.startsWith("Quota ") ||
      (x.name.startsWith("Lookup ") && !x.parameters.jsCode)
  )) {
    assert.equal(n.parameters.options.response.response.responseFormat, "text");
  }
  const raw = simulate([p], (c) =>
    c.kind === "quota"
      ? { statusCode: 200, body: JSON.stringify(quota(1).body) }
      : c.kind === "ship"
        ? {
            statusCode: 201,
            body: JSON.stringify({
              data: { trackings: [{ tracker: { trackingNumber: "TN8", trackerId: "aa" } }] },
            }),
          }
        : null
  );
  assert.equal(raw.writes.at(-1).milestone, "pending");
  const limit = simulate([p], (c) =>
    c.kind === "ship"
      ? { statusCode: 403, body: JSON.stringify(denied(403, "quota_limit_reached").body) }
      : null
  );
  assert.deepEqual(limit.ship, ["primary:8"]);
  assert.equal(limit.writes.at(-1).issue, "quota");
  const timeout = simulate([p], (c) => (c.kind === "ship" ? { error: "timeout" } : null));
  assert.deepEqual(timeout.ship, ["primary:8"]);
  assert.equal(timeout.writes.at(-1).issue, "sync");
});
test("third account takes over only after primary and backup both deny, and stays pinned once used", () => {
  const chain = simulate([parcel("4")], (c) =>
    c.kind === "ship" && c.owner !== "backup2" ? denied() : null
  );
  assert.deepEqual(chain.ship, ["primary:4", "backup:4", "backup2:4"]);
  assert.equal(chain.writes.at(-1).trackingAccount, "backup2");
  assert.equal(chain.writes.at(-1).action, "update");

  const quotaChain = simulate([parcel("4")], (c) =>
    c.kind === "quota" && c.owner !== "backup2" ? denied(401) : null
  );
  assert.deepEqual(quotaChain.ship, ["backup2:4"]);
  assert.equal(quotaChain.writes.at(-1).trackingAccount, "backup2");

  const exhausted = simulate([parcel("4")], (c) => (c.kind === "ship" ? denied() : null));
  assert.deepEqual(exhausted.ship, ["primary:4", "backup:4", "backup2:4"]);
  assert.equal(exhausted.writes.at(-1).action, "issue");
  assert.equal(exhausted.writes.at(-1).issue, "accounts");

  const nonJson = simulate([parcel("4")], (c) =>
    c.kind !== "ship"
      ? null
      : c.owner === "primary"
        ? denied()
        : c.owner === "backup"
          ? { statusCode: 403, body: "Forbidden" }
          : null
  );
  assert.deepEqual(nonJson.ship, ["primary:4", "backup:4", "backup2:4"]);
});

test("pinned backup2 trackers and ambiguous retries never switch account", () => {
  const owned = parcel("9", "backup2", "cc");
  assert.deepEqual(
    code(wf, "Read backup2", [pack({ parcels: [owned] })]).map((x) => x.json.parcelId),
    ["9"]
  );
  assert.deepEqual(
    simulate([owned], (c) => (c.kind === "ship" ? denied() : null)).ship,
    ["backup2:9"]
  );
  assert.deepEqual(simulate([parcel("9", "backup2")]).ship, ["backup2:9"]);
  assert.deepEqual(
    simulate([parcel("9", "backup2")], (c) => (c.kind === "quota" ? denied(401) : null)).ship,
    []
  );
  const quotaLimited = simulate([parcel("9", "backup2")], (c) =>
    c.kind === "ship" ? denied(403, "quota_limit_reached") : null
  );
  assert.deepEqual(quotaLimited.ship, ["backup2:9"]);
  assert.equal(quotaLimited.writes.at(-1).issue, "quota");
});

test("each Ship24 call uses exactly its own account credential; unrelated nodes carry none", () => {
  const expected = { primary: "original", backup: "second", backup2: "third" };
    for (const n of wf.nodes) {
      if (n.parameters?.jsCode) {
        assert.equal(n.credentials, undefined, n.name);
        continue;
      }
      if (!/^(Lookup|Quota|Create) [a-z0-9]/.test(n.name)) continue;
      const c = n.credentials || {};
    const ids = [c.httpBearerAuth?.id, c.httpHeaderAuth?.id].filter(Boolean);
    assert.equal(ids.length, 1, n.name);
    const owner = n.name.includes("backup2")
      ? "backup2"
      : n.name.includes("backup")
        ? "backup"
        : "primary";
    assert.equal(ids[0], expected[owner], n.name);
  }
  const names = wf.nodes.map((n) => n.name);
  assert.equal(new Set(names).size, names.length);
  const positions = wf.nodes.map((n) => n.position.join(","));
  assert.equal(new Set(positions).size, positions.length);
});
test("rejects unsupported extra slots and duplicate credentials before touching the graph", () => {
  assert.throws(
    () => fallback(original(), [backup, backup2, { id: "fourth", name: "Fourth" }]),
    /Too many backup accounts/
  );
  assert.throws(
    () => fallback(original(), [backup, { id: "second", name: "Same account" }]),
    /Duplicate backup credentials/
  );
});
