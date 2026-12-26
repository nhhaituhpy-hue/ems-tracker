import test from "node:test";
import assert from "node:assert/strict";
import { tracking, notifier } from "../ops/ems-workflows.mjs";
import { runInNewContext } from "node:vm";
// Exercise the actual embedded Code node bodies with offline n8n bindings.
const fixture = (names) => ({
  nodes: names.map((name) => ({ name, parameters: {}, position: [0, 0] })),
  connections: { "Get Pending Parcels": { main: [[{ node: "Ship24 Quota" }]] } },
});
const input = tracking(fixture(["Plan Requests", "Map Results", "Ship24 Track"]));
function run(wf, name, items, prior = {}) {
  const node = wf.nodes.find((n) => n.name === name);
  const itemList = (xs) => ({ all: () => xs, first: () => xs[0] });
  return runInNewContext(
    `(function(){${node.parameters.jsCode}})()`,
    {
      $input: itemList(items),
      $: (name) => itemList(prior[name]),
      $execution: { id: "test" },
    },
    { timeout: 1000 }
  );
}
test("nothing to track: skip the Ship24 quota request itself", () => {
  const next = input.connections["Get Pending Parcels"].main[0][0].node;
  assert.notEqual(next, "Ship24 Quota");
  assert.equal(run(input, next, [{ json: { count: 0, parcels: [] } }]).length, 0);
  assert.equal(
    run(input, next, [{ json: { count: 1, parcels: [{ trackingNumber: "A" }] } }]).length,
    1
  );
});
test("preserve queried identity and version even with reordered results and quota cap", () => {
  const list = [
    {
      json: {
        parcels: [
          { id: "one", trackingNumber: "A", trackingVersion: 3, trackerId: "aa" },
          { id: "two", trackingNumber: "B", trackingVersion: 4 },
          { id: "three", trackingNumber: "C", trackingVersion: 5 },
        ],
      },
    },
  ];
  const plan = run(
    input,
    "Plan Requests",
    [{ json: { data: { quotas: [{ quota: { remaining: 1 } }] } } }],
    { "Get Pending Parcels": list }
  );
  assert.equal(plan.length, 2);
  const resp = (number) => ({
    json: {
      data: {
        trackings: [
          {
            tracker: { trackingNumber: number, trackerId: number.toLowerCase().repeat(2) },
            shipment: { statusMilestone: "delivered" },
          },
        ],
      },
    },
  });
  const updates = run(input, "Map Results", [resp("B"), resp("A")], { "Plan Requests": plan });
  const x = updates.find((e) => e.json.parcelId === "one").json;
  assert.equal(x.trackerId, "aa");
  assert.equal(x.trackingNumber, "A");
  assert.equal(x.trackingVersion, 3);
  assert.equal(run(input, "Map Results", [resp("X")], { "Plan Requests": plan }).length, 0);
});
const notify = notifier(
  fixture(["Build Message", "Send Zalo Notification", "Respond"]),
  "test-table"
);
test("Zalo retries keep delivery ID; only an acknowledged send can bypass the bot", () => {
  const msg = {
    event: "parcel.delivered",
    summary_text: "Delivered",
    delivery_id: "aca7c032-567f-4eb2-88d6-dacbe6809a24",
  };
  const build = () =>
    run(notify, "Build Message", [{ json: { value: "group" } }], {
      Webhook: [{ json: { body: msg } }],
    })[0].json;
  assert.equal(build().idempotencyKey, "ems:" + msg.delivery_id);
  assert.equal(build().text, msg.summary_text);
  assert.equal(notify.connections["Send Zalo Notification"].main[0][0].node, "Record Zalo success");
  assert.equal(notify.connections["Record Zalo success"].main[0][0].node, "Respond");
});
