// Upgrade *already integrated* n8n exports. No credentials, group IDs or photo URLs in source.
function node(w, name) {
  const item = w.nodes.find(n => n.name === name);
  if (!item) throw Error(`Missing ${name}`);
  return item;
}
function replace(n, from, to) {
  const p = n.parameters;
  if (p.jsCode.split(from).length !== 2) throw Error(`Unexpected ${n.name}`);
  p.jsCode = p.jsCode.replace(from, () => to);
}

// Keep the existing caller input schema. Only native image events set the photo field;
// never parse a user-supplied JSON envelope or a URL typed into a text command.
const parser = String.raw`const stop = {json:{process:false,action:'none'}};
if (!groupId || !senderId || !messageId || message.from?.is_bot || messageId==='webhook-test') return stop;
const chatType = message.chat?.chat_type;
const isImage = event.event_name === 'message.image.received';
if (!isImage && event.event_name !== 'message.text.received') return stop;
const ems = /^(?:@(?:VOR\s+TUH\s+Bot|Bot\s+Auto\s+TUH)\s+)?(ems(?:\s+[^\r\n]*)?)$/i.exec(rawText);
const make = (state,question) => ({json:{eventId,groupId,senderId,messageId,executionId,
  question,action:'ems',targetDateIso:null,process:true,state}});
if (isImage) {
  if (chatType !== 'PRIVATE' || typeof message.photo_url !== 'string' || !message.photo_url) return stop;
  return make('PHOTO', message.photo_url);
}
if (chatType==='PRIVATE') {
  const match = /^(ems|xác nhận|xac nhan|hủy|huỷ|huy)\s+([a-f0-9]{6})$/iu.exec(rawText);
  if (match) {
    const verb = match[1].toLowerCase();
    if (verb==='ems' && /^\d{6}$/.test(match[2])) return make('VERIFY',match[2]);
    if (verb!=='ems') return make(verb.startsWith('x')?'CONFIRM':'CANCEL',match[2].toUpperCase());
  }
  if (ems) return stop;
}
if (ems) return chatType==='GROUP' ? make('STATION',ems[1]) : stop;
`;
const gate = String.raw`const req=$('When Called by Main').first().json;
const station=String($input.first().json.value||'').trim();
const {groupId:chatId,senderId,messageId,question,state}=req;
if (!station || !chatId || !senderId || !messageId || req.action!=='ems' || req.process!==true) return [];
const ids={chatId,senderId,messageId};
if (state==='STATION' || state==='ACCEPTED') {
  if (chatId!==station) return [];
  if (/^ems\s+otp$/i.test(question)) return [{json:{...ids,chatType:'GROUP',action:'otp'}}];
  const m=/^ems\s+([a-z0-9][a-z0-9-]{4,38}[a-z0-9])$/i.exec(question);
  const trackingNumber=m && /\d/.test(m[1]) && !/^\d{6}$/.test(m[1]) ? m[1].toUpperCase() : '';
  return [{json:{groupId:station,messageId,trackingNumber}}];
}
if(chatId===station || !['PHOTO','VERIFY','CONFIRM','CANCEL'].includes(state)) return [];
return [{json:{...ids,chatType:'PRIVATE',action:state.toLowerCase(),
  ...(state==='PHOTO'?{photoUrl:question}:{code:question})}}];`;

export function watchWorkflows(original, child, originalHelp) {
  const [inbound, command, help] = structuredClone([original, child, originalHelp]);
  const trigger = node(inbound, "Zalo Bot Trigger");
  if (trigger.parameters.event !== "message.text.received" || !trigger.credentials?.zaloBotApi ||
      !node(inbound,"Resolve Command Route").parameters.jsCode.includes(`'${command.id}'`)) {
    throw Error("Check active trigger and EMS route before upgrading");
  }
  trigger.parameters.event = "anyMessage";
  for (const w of [inbound, command]) Object.assign(w.settings, {
    saveManualExecutions:false, saveDataSuccessExecution:"none", saveDataErrorExecution:"none",
  });
  const p = node(inbound,"Validate Bot Event").parameters;
  const from = p.jsCode.indexOf("const ems = ");
  const to = p.jsCode.indexOf("const commandMatch =");
  if (from < 0 || to <= from) throw Error("Unexpected validator");
  p.jsCode = p.jsCode.slice(0,from) + parser + p.jsCode.slice(to);
  node(command,"Gate EMS group").parameters.jsCode = gate;
  replace(node(help,"Format Help Response"),
    "'ems <mã vận đơn> — Tạo hồ sơ và theo dõi EMS trong nhóm Đài.',",
    "'ems <mã vận đơn> — Chỉ theo dõi, báo khi giao. Không tạo QR.',\n" +
    "  'ems otp — Xin mã trong nhóm Đài, sau đó nhắn riêng để gửi ảnh vận đơn.',");
  const router = node(inbound,"Resolve Command Route");
  if(router.parameters.mode !== "runOnceForEachItem") throw Error("Unknown routing mode");
  router.parameters.jsCode = router.parameters.jsCode.replaceAll("return [];", "return null;");
  const ack = node(command,"Format EMS response");
  replace(ack,"Đã tạo hồ sơ '+body.code+' cho vận đơn ","Đã thêm theo dõi vận đơn ");
  replace(ack,"kết quả tạo hồ sơ", "kết quả đăng ký");
  replace(ack,"Không tạo thêm hồ sơ.", "Không đăng ký lại.");
  for (const name of ["Valid number","Register EMS","Format EMS response","EMS usage"]) {
    node(command,name).position[0] += 240;
  }
  const fork = structuredClone(node(command,"Valid number"));
  Object.assign(fork,{name:"Private intake?", id:"ems-private-branch",position:[720,0]});
  Object.assign(fork.parameters.conditions.conditions[0],{
    id:"private-action",leftValue:"={{ !!$json.action }}",
  });
  const http = structuredClone(node(command,"Register EMS"));
  Object.assign(http,{id:"ems-private-post", name:"Private EMS",position:[960,-250]});
  http.parameters.url = "https://ems.cnsvn.com/api/integrations/zalo/private";
  http.parameters.options.timeout = 80000;
  const reply = {type:"n8n-nodes-base.code", typeVersion:2, id:"ems-private-response",
    name:"Private response",position:[1200,-250], parameters:{jsCode:String.raw`
const req = $('Gate EMS group').first().json;
const {statusCode,body}=$input.first().json;
if(statusCode===403 || body?.silent===true || !req.chatId) return [];
const text = statusCode===200 && typeof body?.text==='string' && body.text.trim()
  ? body.text : 'Chưa xác minh được kết quả. Vui lòng kiểm tra EMS Tracker trước khi thử lại.';
return [{json:{chatId:req.chatId,text}}];`}};
  command.nodes.push(fork,http,reply);
  const link = (...names) => ({main:names.map(name=>[{node:name,type:"main",index:0}])});
  command.connections["Gate EMS group"]=link(fork.name);
  command.connections[fork.name]=link(http.name,"Valid number");
  command.connections[http.name]=link(reply.name);
  return {inbound, command, help};
}
