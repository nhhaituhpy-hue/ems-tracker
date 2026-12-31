// Offline transformer. Supply n8n metadata references, never a plaintext key.
function get(w, name) {
  const n = w.nodes.find(n => n.name === name);
  if (!n) throw Error(`Missing ${name}`);
  return n;
}
function insert(w, name, anchor, addition) {
  const p = get(w, name).parameters;
  if (p.jsCode.split(anchor).length !== 2 || p.jsCode.includes(addition)) {
    throw Error(`Unexpected or already updated node: ${name}`);
  }
  p.jsCode = p.jsCode.replace(anchor, () => addition + anchor);
}
const parse = String.raw`const ems = /^(?:@VOR\s+TUH\s+Bot\s+)?(ems(?:\s+[^\r\n]*)?)$/i.exec(rawText);
if (ems && event.event_name === 'message.text.received' && groupId && senderId && messageId) {
  return { json: {eventId, groupId, senderId, messageId, executionId, question:ems[1],
    action:'ems', targetDateIso:null, process:true, state:'ACCEPTED'} };
}
`;

export function emsCommand(original, originalHelp, notifier, credential, workflowId) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(workflowId || "")) throw Error("Incorrect workflow ID");
  const inbound = structuredClone(original);
  const help = structuredClone(originalHelp);
  insert(inbound, "Validate Bot Event", "const commandMatch =", parse);
  insert(inbound, "Resolve Command Route", "  help:",
    `  ems: { workflowId: '${workflowId}', description: 'Create EMS parcel' },\n`);
  insert(help, "Format Help Response", "  'help —",
    "  'ems <mã vận đơn> — Tạo hồ sơ và theo dõi EMS trong nhóm Đài.',\n");
  return { inbound, help, command: makeCommand(help, notifier, credential) };
}
const gate = String.raw`const req = $('When Called by Main').first().json;
const allowed = String($input.first().json.value || '').trim();
if (!allowed || allowed !== req.groupId || !req.senderId || !req.messageId ||
    req.action !== 'ems' || req.process !== true) return [];
const m = /^ems\s+([a-z0-9][a-z0-9-]{4,38}[a-z0-9])$/i.exec(req.question);
const trackingNumber = m && /\d/.test(m[1]) ? m[1].toUpperCase() : '';
return [{json:{groupId:allowed,messageId:req.messageId,trackingNumber}}];`;

const response = String.raw`const {groupId:chatId,trackingNumber}=$('Gate EMS group').first().json;
const {statusCode,body}=$input.first().json;
if (statusCode===200 && body?.state==='replayed') return [];
let text='Chưa xác minh được kết quả tạo hồ sơ. Vui lòng kiểm tra EMS Tracker trước khi gửi lại.';
if (statusCode===409 && body?.state==='duplicate') {
  text='Vận đơn '+trackingNumber+' đã có trong EMS Tracker. Không tạo thêm hồ sơ.';
} else if (statusCode===201 && body?.state==='created' && /^EMS-\d{4}-\d{4,}$/.test(body.code) &&
    /^\/s\/[a-zA-Z0-9_-]{32}$/.test(body.statusPath)) {
  text='Đã tạo hồ sơ '+body.code+' cho vận đơn '+trackingNumber+'.'+
    '\nBot sẽ báo khi hãng vận chuyển xác nhận đã giao.'+
    '\nXem trạng thái: https://ems.cnsvn.com'+body.statusPath;
}
return [{json:{chatId,text}}];`;
const usage = `return [{json:{chatId:$input.first().json.groupId,
  text:'Nhập một mã vận đơn theo mẫu: ems EE123456789VN'}}];`;

export function makeCommand(help, notifier, credential) {
  if (!credential?.id || !credential.name) throw Error("Missing EMS intake credential");
  const table = get(notifier, "Read Zalo Bot Config").parameters;
  if (!table.dataTableId?.value || table.filters?.conditions[0]?.keyValue !== "default_group_id") {
    throw Error("Missing station group configuration");
  }
  const nodes = [];
  const connections = {};
  function add(name, type, typeVersion, parameters, x, y = 0, extra = {}) {
    nodes.push({name, type: `n8n-nodes-base.${type}`, typeVersion, parameters,
      position:[x*240, y], id:`ems-zalo-${nodes.length}`, ...extra});
  }
  function link(from, ...targets) {
    connections[from] = {main:targets.map(node=>[{node, type:"main", index:0}])};
  }
  const start = "When Called by Main";
  add(start, "executeWorkflowTrigger", 1.1, structuredClone(get(help, start).parameters), 0);
  add("Station group", "dataTable", 1.1, structuredClone(table), 1);
  add("Gate EMS group", "code", 2, {jsCode:gate}, 2);
  add("Valid number", "if", 2.3, {conditions:{options:{caseSensitive:true,leftValue:"",
    typeValidation:"strict",version:3},combinator:"and", conditions:[{id:"valid-ems",
      leftValue:"={{ !!$json.trackingNumber }}",rightValue:true,
      operator:{type:"boolean",operation:"true",singleValue:true}}]},options:{}}, 3);
  add("Register EMS", "httpRequest", 4.2, {
    url:"https://ems.cnsvn.com/api/integrations/zalo/ems", method:"POST",
    authentication:"genericCredentialType",genericAuthType:"httpHeaderAuth",
    sendBody:true, specifyBody:"json",jsonBody:"={{ JSON.stringify($json) }}",
    options:{timeout:15000,redirect:{redirect:{followRedirects:false}},
      response:{response:{neverError:true,fullResponse:true,responseFormat:"json"}}},
  }, 4, 0, {onError:"continueRegularOutput",credentials:{httpHeaderAuth:{id:credential.id,name:credential.name}}});
  add("Format EMS response", "code", 2, {jsCode:response}, 5);
  add("EMS usage", "code", 2, {jsCode:usage}, 4, 240);
  link(start, "Station group");
  link("Station group", "Gate EMS group");
  link("Gate EMS group", "Valid number");
  link("Valid number", "Register EMS", "EMS usage");
  link("Register EMS", "Format EMS response");
  return {name:"zalo-bot-cmd-ems",nodes,connections,settings:{executionOrder:"v1",
    callerPolicy:"workflowsFromSameOwner",saveDataErrorExecution:"none",
    saveDataSuccessExecution:"none",saveManualExecutions:false}};
}
