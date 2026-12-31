import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emsCommand } from "../ops/zalo-ems.mjs";
import { watchWorkflows } from "../ops/zalo-watch.mjs";

const dir = process.env.ZALO_WATCH_DIR;
const n = (w,name) => w.nodes.find(x=>x.name===name);
const load = name => JSON.parse(readFileSync(join(dir, name+".json")));
const outputs = (w,name,json,prior={}) => {
  const frame = value => ({first:()=>({json:value}), all:()=>[{json:value}]});
  return runInNewContext(`(function(){${n(w,name).parameters.jsCode}})()`,{
    $json:json, $input:frame(json), $:k=>frame(prior[k]),$execution:{id:"qa"},
  }, {timeout:1000});
};
const make = (type,text,photo_url) => ({event_name:photo_url?"message.image.received":"message.text.received",
  message:{chat:{id:type==="GROUP"?"station":"dm",chat_type:type},from:{id:"member"},message_id:"m",text,photo_url}});
function offline() {
  const code = (name,jsCode) => ({name,parameters:{mode:"runOnceForEachItem",jsCode}});
  const parent = {settings:{}, nodes:[
    {name:"Zalo Bot Trigger",parameters:{event:"message.text.received"},credentials:{zaloBotApi:{id:"test"}}},
    code("Validate Bot Event",`const event=$json, message=event.message;
      const rawText=message.text,groupId=message.chat.id,senderId=message.from.id,messageId=message.message_id;
      const eventId='e',executionId='r';
      const commandMatch = /^(lt|sirms|help)/.exec(rawText);
      return {json:{action:commandMatch?.[1],process:!!commandMatch}};`),
    code("Resolve Command Route",`const routes={
  help: {workflowId:'help'}};
      if (!$json.process) return [];
      return {json:{...$json,subWorkflowId:routes[$json.action].workflowId}};`),
  ]};
  const help = {nodes:[{name:"When Called by Main",parameters:{}},code("Format Help Response",
    `const text=[
  'help — usage'].join(' ');return {json:{text}};`)]};
  const notifier={nodes:[{name:"Read Zalo Bot Config",parameters:{dataTableId:{value:"qa"},
    filters:{conditions:[{keyValue:"default_group_id"}]}}}]};
  const c=emsCommand(parent,help,notifier,{id:"qa",name:"test"},"child");
  return [c.inbound,{...c.command,id:"child"},c.help];
}
const fixtures = dir ? ["zalo-bot-inbound","zalo-bot-cmd-ems","zalo-bot-cmd-help"].map(load) : offline();
const compile = () => watchWorkflows(...fixtures);
test("one trigger, only direct photos, no leaking instructions to another group", () => {
  const {inbound,command,help} = compile();
  assert.equal(n(inbound,"Zalo Bot Trigger").parameters.event,"anyMessage");
  assert.equal(inbound.settings.saveDataSuccessExecution,"none");
  assert.equal(inbound.nodes.length,fixtures[0].nodes.length);
  const validate = event=>outputs(inbound,"Validate Bot Event",event)?.json;
  const image = "https://photo.zdn.vn/photo.jpg";
  assert.ok(!validate(make("GROUP","ems AA123456VN",image))?.process);
  assert.ok(!validate(make("PRIVATE","ems AA123456VN"))?.process);
  const gate = (ev,value="station") => {
    const v = validate(ev);
    const route = outputs(inbound,"Resolve Command Route",v).json;
    assert.equal(route.subWorkflowId,command.id);
    return outputs(command,"Gate EMS group",{value},{"When Called by Main":v});
  };
  assert.equal(gate(make("GROUP","@VOR TUH Bot ems otp"),"wrong").length,0);
  assert.equal(gate(make("GROUP","ems otp"))[0].json.action,"otp");
  assert.equal(validate(make("GROUP","@Bot Auto TUH ems otp")).action,"ems");
  for (const name of ["@Bot Auto TUH", "@VOR TUH Bot"]) {
    assert.equal(gate(make("GROUP",`${name} ems otp`))[0].json.action,"otp");
    assert.equal(gate(make("GROUP",`${name} ems otp`),"other").length,0);
    assert.equal(gate(make("GROUP",`${name} ems ee123456789vn`))[0].json.trackingNumber,"EE123456789VN");
    assert.ok(!validate(make("PRIVATE",`${name} ems otp`))?.process);
    assert.ok(!validate(make("GROUP",`${name} ems otp`,image))?.process);
  }
  assert.ok(!validate(make("GROUP","@Bot khác ems otp"))?.process);
  const photo = gate(make("PRIVATE","",image))[0].json;
  assert.equal(photo.action,"photo");assert.equal(photo.photoUrl,image);
  assert.equal(photo.chatId,"dm");assert.equal(photo.senderId,"member");
  assert.equal(gate(make("PRIVATE","ems 202735"))[0].json.code,"202735");
  assert.equal(gate(make("PRIVATE","Xác nhận ABC123"))[0].json.action,"confirm");
  assert.equal(gate(make("PRIVATE","Hủy ABC123"))[0].json.action,"cancel");
  assert.equal(gate(make("GROUP","ems ee123456789vn"))[0].json.trackingNumber,"EE123456789VN");
  assert.equal(gate(make("GROUP","ems 202735"))[0].json.trackingNumber,"");
  for(const text of ["lt","lt mai","sirms","help","lt 12/09/27"]) {
    const event = make("GROUP",text);
    assert.equal(JSON.stringify(validate(event)),JSON.stringify(outputs(fixtures[0],"Validate Bot Event",event).json));
  }
  assert.match(outputs(help,"Format Help Response",{}).json.text,/ems otp/);
});
test("private response sticks to the original chat; group text has no dossier or QR promise", () => {
  const {command,inbound}=compile();
  const req={chatId:"dm",chatType:"PRIVATE",action:"photo"};
  assert.equal(command.connections["Gate EMS group"].main[0][0].node,"Private intake?");
  const url = n(command,"Private EMS").parameters.url;
  assert.equal(url,"https://ems.cnsvn.com/api/integrations/zalo/private");
  const render = (statusCode,body) => outputs(command,"Private response",{statusCode,body},{"Gate EMS group":req});
  assert.equal(render(200,{text:"preview",chatId:"other"})[0].json.chatId,"dm");
  assert.equal(render(200,{silent:true}).length,0);
  assert.equal(render(403,{text:"do not leak"}).length,0);
  assert.doesNotMatch(render(500,{text:"do not leak"})[0].json.text,/do not leak/);
  const answer=outputs(command,"Format EMS response",{statusCode:201,body:{state:"created",code:"EMS-2026-0001",statusPath:"/s/"+"a".repeat(32)}},
    {"Gate EMS group":{groupId:"station",trackingNumber:"EE123456789VN"}})[0].json;
  assert.match(answer.text,/theo dõi/);assert.doesNotMatch(answer.text,/hồ sơ|QR|\/c\//);
  assert.equal(outputs(inbound,"Resolve Command Route",{process:false}),null);
});