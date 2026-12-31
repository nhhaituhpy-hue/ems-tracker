import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emsCommand } from "../ops/zalo-ems.mjs";

const source = process.env.ZALO_WORKFLOW_DIR;
const node = (w, name) => w.nodes.find(n => n.name === name);
const named = (name, jsCode = "") => ({ name, parameters: { jsCode } });
const load = (name, nodes) => source
  ? JSON.parse(readFileSync(join(source, name + ".json"), "utf8"))
  : { name, nodes, settings: {}, connections: {} };
const inbound = load("zalo-bot-inbound", [
  named("Validate Bot Event", `const event=$json, message=event.message;
const rawText = String(message.text || '').trim();
const eventId='event', executionId='exec', groupId=message.chat.id, senderId=message.from.id, messageId=message.message_id;
const commandMatch = /^(help|sirms|lt)$/i.exec(rawText);
return {json:{action:commandMatch?.[1]||'none',process:!!commandMatch}};`),
  named("Resolve Command Route", `const COMMAND_ROUTES = {
  help:{workflowId:'help'},lt:{workflowId:'lt'},sirms:{workflowId:'sirms'}};
return {json:{...$json, subWorkflowId:COMMAND_ROUTES[$json.action]?.workflowId}};`),
]);
const help = load("zalo-bot-cmd-help", [named("When Called by Main"),
  named("Format Help Response", `const text = [
  'help — Liệt kê các lệnh.',
].join(' ');return {json:{text}};`)]);
const notifier = load("ems-tracker-notifier", [{name:"Read Zalo Bot Config",parameters:{
  dataTableId:{value:"config"}, filters:{conditions:[{keyName:"key",keyValue:"default_group_id"}]},
}}]);
const ref = { id: "qaHeader", name: "EMS Zalo Intake" };
const candidate = emsCommand(inbound, help, notifier, ref, "qaWorkflow");
function run(w, name, json, prior = {}) {
  const js = node(w, name).parameters.jsCode;
  const bind = value => ({first:()=>({json:value}), all:()=>[{json:value}]});
  return runInNewContext(`(function(){${js}})()`, { $json:json, $input:bind(json),
    $: n => bind(prior[n]), $execution:{id:"test"}}, {timeout:500});
}
const event = text => ({event_name:"message.text.received", message:{text,chat:{id:"station"},
  from:{id:"member"},message_id:"msg1"}});
const validate = text => run(candidate.inbound, "Validate Bot Event", event(text)).json;
test("route the direct or mentioned command to the EMS workflow only", () => {
  for (const text of ["@VOR TUH Bot ems EE123456789VN", "EMS ee123456789vn"]) {
    const req = validate(text);
    assert.equal(req.action, "ems");
    assert.equal(run(candidate.inbound, "Resolve Command Route", req).json.subWorkflowId, "qaWorkflow");
  }
  assert.equal(validate("chuyển ems EE123456789VN").process, false);
  assert.equal(validate("@VOR TUH Bot xem ems EE123456789VN").process, false);
});
test("group gate blocks other chats and limits the submitted data", () => {
  assert.ok(candidate.command);
  const req = validate("@VOR TUH Bot ems ee123456789vn");
  const gate = (value, request=req) => run(candidate.command, "Gate EMS group", {value}, {"When Called by Main":request});
  for (const value of ["outside", "", undefined]) assert.equal(gate(value).length, 0);
  for (const field of ["senderId", "messageId", "groupId"]) {
    assert.equal(gate("station", { ...req, [field]:"" }).length, 0);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(gate("station")[0].json)), {
    groupId:"station", messageId:"msg1", trackingNumber:"EE123456789VN",
  });
  for (const text of ["ems", "ems invalid", "ems ABC1234 ABC5678", "ems <b>AAAA111</b>"]) {
    assert.equal(gate("station", validate(text))[0].json.trackingNumber, "");
  }
  const post = node(candidate.command,"Register EMS");
  assert.equal(post.parameters.url, "https://ems.cnsvn.com/api/integrations/zalo/ems");
  assert.deepEqual(post.credentials, {httpHeaderAuth:ref});
  assert.equal(candidate.command.nodes.filter(n=>n.credentials).length,1);
  assert.ok(run(candidate.help,"Format Help Response",req).json.text.includes("ems <mã vận đơn>"));
});
test("reply only acknowledges a confirmed insert, never a timeout, QR URL or redelivery", () => {
  const prior = {"Gate EMS group":{groupId:"station", trackingNumber:"EE123456789VN"}};
  const result = (statusCode,body) => run(candidate.command,"Format EMS response",{statusCode,body},prior);
  const good = {code:"EMS-2026-0012",state:"created",statusPath:"/s/" + "a".repeat(32)};
  const reply = result(201, good)[0]?.json;
  assert.equal(reply?.chatId, "station");
  assert.match(reply.text,/EMS-2026-0012/);
  assert.ok(reply.text.includes("https://ems.cnsvn.com/s/"));
  assert.match(result(409,{state:"duplicate"})[0].json.text,/đã có/);
  assert.equal(result(200,{state:"replayed"}).length,0);
  for (const bad of [result(200,good),result(201,{...good,statusPath:"/c/secret"}),result(503,{}),result()]) {
    assert.match(bad[0].json.text,/Chưa xác minh/);
    assert.ok(!bad[0].json.text.includes("/c/"));
  }
});

test("existing routes and the shared trigger are unchanged", () => {
  for (const text of ["sirms","help","lt","lt mai","lt 02/12/2026","@VOR TUH Bot sirms"]) {
    const req = validate(text);
    const old = run(inbound,"Validate Bot Event",event(text)).json;
    assert.deepEqual(JSON.stringify(req),JSON.stringify(old));
    if (req.process) {
      const route = run(candidate.inbound,"Resolve Command Route",req).json;
      assert.equal(route.subWorkflowId,run(inbound,"Resolve Command Route",old).json.subWorkflowId);
    }
  }
  assert.deepEqual(node(candidate.inbound,"Zalo Bot Trigger"),node(inbound,"Zalo Bot Trigger"));
  assert.deepEqual(candidate.inbound.connections,inbound.connections);
  assert.throws(()=>emsCommand(candidate.inbound,help,notifier,ref,"other"));
});
