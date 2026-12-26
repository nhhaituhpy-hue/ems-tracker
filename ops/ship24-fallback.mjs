// Transform the published, single-account EMS workflow. Never serialize key material.
// Each branch runs at most once per schedule tick; node names are unique per branch.
const classify = `function parse(r){
 if(typeof r.body!=='string')return r;
 try{return {statusCode:r.statusCode,body:JSON.parse(r.body)};}catch{return {statusCode:r.statusCode};}
}
function failure(r){
 const errors=Array.isArray(r.body?.errors)?r.body.errors:[];
 if(errors.some(e=>e?.code==='quota_limit_reached'))return 'quota';
 if([401,403].includes(r.statusCode))return 'accounts';
 return 'sync';
}`;
function budget(source, owner, nextOwner) {
  return `${classify}
 const r=parse($input.first().json);
 const quotas=r.body?.data?.quotas;
 const plan=Array.isArray(quotas)?quotas.find(q=>q?.plan?.type==='per-shipment'):null;
 const q=plan?.quota;
 let left=q?.remaining===null && q.limit===null?Number.MAX_SAFE_INTEGER:q?.remaining;
 const hasNext=${Boolean(nextOwner)};
 return $('${source}').all().map(({json:p})=>{
   let issue=failure(r);
   if(r.statusCode===200 && Number.isSafeInteger(left)){
     if(left-- > 0)return {json:{...p,pinned:Boolean(p.trackingAccount && p.action!=='fallback'),trackingAccount:'${owner}',action:'claim'}};
     issue='quota';
   }
   const retry=issue==='accounts' && hasNext && !p.pinned;
   return {json:{...p,action:retry?'fallback':'issue',issue}};
 });`;
}
function mapResults(source) {
  return String.raw`${classify}
 const requests=$('${source}').all();
 const byIndex=new Map();
 for(const [index,item] of $input.all().entries()){
   const pair=Array.isArray(item.pairedItem)?item.pairedItem[0]:item.pairedItem;
   const key=typeof pair==='number'?pair:pair?.item ?? (requests.length===1?index:-1);
   if(key>=0)byIndex.set(key,byIndex.has(key)?null:item.json);
 }
 return requests.map(({json:p},i)=>{
   const r=parse(byIndex.get(i)||{});
   const rows=r.body?.data?.trackings;
   const t=Array.isArray(rows) && rows.find(x=>x?.tracker?.trackingNumber===p.trackingNumber &&
     typeof x.tracker.trackerId==='string' && x.tracker.trackerId && (!p.trackerId || x.tracker.trackerId===p.trackerId));
   if(!t || ![200,201].includes(r.statusCode) || (p.trackerId && !t.shipment?.statusMilestone)){
     const issue=failure(r);
     return {json:{...p,action:!p.trackerId && [401,403,422].includes(r.statusCode)?'reject':'issue',issue}};
   }
   const all=Array.isArray(t.events)?t.events.filter(Boolean):[];
   const keep=all.slice(0,30);
   const posting=all.find(e=>/^(EMA\b|Chấp nhận gửi\b)|Posting\s*\/\s*Collection/i.test(e.status));
   if(posting && !keep.includes(posting))keep[29]=posting;
   const events=keep.map(e=>({status:e.status||'',datetime:e.occurrenceDatetime||'',location:e.location||'',milestone:e.statusMilestone||''}));
   return {json:{...p,action:'update',trackerId:t.tracker.trackerId,milestone:t.shipment?.statusMilestone||'pending',statusCode:t.shipment?.statusCode||'',events}};
 });`;
}
export function fallback(w, credentials) {
  const extras = Array.isArray(credentials) ? credentials : [credentials];
  if (!extras.length || extras.some((c) => !c?.id)) throw Error("Invalid credentials");
  if (extras.length > 2) throw Error("Too many backup accounts");
  if (new Set(extras.map((c) => c.id)).size !== extras.length)
    throw Error("Duplicate backup credentials");
  const accounts = ["primary", ...extras.map((_, i) => (i === 0 ? "backup" : `backup${i + 1}`))];
  const credentialByAccount = Object.fromEntries(accounts.slice(1).map((a, i) => [a, extras[i]]));
  const nextAccount = (owner) => accounts[accounts.indexOf(owner) + 1] || null;
  const node = (name) => w.nodes.find((n) => n.name === name);
  if (!node("Has shipments") || node("Read primary")) throw Error("Unexpected EMS workflow");
  const quota = node("Ship24 Quota"),
    track = node("Ship24 Track"),
    update = node("Update EMS Tracker");
  if (!quota || !track || !update) throw Error("Invalid credentials");
  if (extras.some((c) => c.id === track.credentials.httpHeaderAuth.id)) throw Error("Invalid credentials");
  const old = [
    "Ship24 Quota",
    "Ship24 Track",
    "Plan Requests",
    "Map Results",
    "Update EMS Tracker",
  ];
  w.nodes = w.nodes.filter((n) => !old.includes(n.name));
  for (const name of [...old, "Has shipments"]) delete w.connections[name];
  function add(from, name, template, x, y) {
    const n = {
      ...structuredClone(template),
      id: "ems-" + name.toLowerCase().replaceAll(" ", "-"),
      name,
      position: [200 + x * 235, y],
    };
    if (node(name) || !node(from)) throw Error(name);
    w.nodes.push(n);
    (w.connections[from] ??= { main: [[]] }).main[0].push({ node: name, type: "main", index: 0 });
    return name;
  }
  const code = (from, name, jsCode, x, y) =>
    add(from, name, { type: "n8n-nodes-base.code", typeVersion: 2, parameters: { jsCode } }, x, y);
  function request(from, name, template, owner, x, y) {
    add(from, name, template, x, y);
    const n = node(name);
    if (owner !== "primary") {
      n.credentials = { httpBearerAuth: credentialByAccount[owner] };
      n.parameters.genericAuthType = "httpBearerAuth";
    }
    Object.assign(n.parameters.options, {
      response: {
        response: {
          neverError: true,
          fullResponse: true,
          responseFormat: "text",
          outputPropertyName: "body",
        },
      },
      redirect: { redirect: { followRedirects: false } },
    });
    return name;
  }
  const select = (name, condition, y) =>
    code(
      "Has shipments",
      name,
      `const checkedAt=new Date().toISOString();
 return $input.first().json.parcels.filter(p=>p.trackingNumber && (${condition})).map(p=>({json:{
 parcelId:p.id,trackingNumber:p.trackingNumber,trackingVersion:p.trackingVersion,trackerId:p.trackerId||'',trackingAccount:p.trackingAccount,checkedAt,attempt:String($execution.id)}}));`,
      0,
      y
    );
  accounts.forEach((owner, i) => {
    const y = -660 + i * 220;
    const reads = select("Read " + owner, `p.trackerId && p.trackingAccount==='${owner}'`, y);
    const lookup = request(reads, "Lookup " + owner, track, owner, 1, y);
    const results = code(lookup, "Lookup results " + owner, mapResults(reads), 2, y);
    add(results, "Apply " + owner, update, 3, y);
  });
  // Do not carry shipping data, headers or error bodies into the admin warning.
  const filter = (source, name, condition, x, y) =>
    code(
      source,
      name,
      `return $input.all().filter(({json:p})=>${condition}).map(({json})=>({json}));`,
      x,
      y
    );
  // Give every register branch its own row so the canvas stays readable.
  let row = 0;
  const nextRow = () => 210 + row++ * 320;
  function register(source, owner, suffix, x, y, nextOwner) {
    // The quota endpoint is rate limited: send one item, not one request per parcel.
    const one = code(source, "Check plan " + suffix, "return [{json:{}}];", x, y);
    const q = request(one, "Quota " + suffix, quota, owner, x + 1, y);
    const plan = code(q, "Budget " + suffix, budget(source, owner, nextOwner), x + 2, y);
    const warn = filter(plan, "Budget issues " + suffix, "p.action==='issue'", x + 3, y - 160);
    add(warn, "Report budget " + suffix, update, x + 4, y - 160);
    const jobs = filter(plan, "Claims " + suffix, "p.action==='claim'", x + 3, y);
    const claim = add(jobs, "Reserve " + suffix, update, x + 4, y);
    const active = code(
      claim,
      "Register " + suffix,
      `const confirmed=new Set($input.all().filter(i=>i.json.claimed===true).map(i=>i.json.parcelId));
     return $('${jobs}').all().filter(i=>confirmed.has(i.json.parcelId)).map(({json})=>({json}));`,
      x + 5,
      y
    );
    const post = request(active, "Create " + suffix, track, owner, x + 6, y);
    const mapped = code(post, "Registration results " + suffix, mapResults(active), x + 7, y);
    const save = add(mapped, "Save " + suffix, update, x + 8, y);
    const rejected = code(
      save,
      "Denied " + suffix,
      `const released=new Set($input.all().filter(i=>i.json.released===true).map(i=>i.json.parcelId));
     const next='${nextOwner || ""}';
     return $('${mapped}').all().filter(i=>i.json.action==='reject').map(({json:p})=>({json:{...p,
       ...(next && !p.pinned && p.issue==='accounts' && released.has(p.parcelId)
         ? {action:'fallback',trackingAccount:''} : {action:'issue'})}}));`,
      x + 9,
      y
    );
    const bad = filter(rejected, "Unresolved " + suffix, "p.action==='issue'", x + 10, y - 160);
    add(bad, "Report denial " + suffix, update, x + 11, y - 160);
    if (nextOwner) {
      const denied = filter(rejected, "Denied by " + suffix, "p.action==='fallback'", x + 10, y);
      register(
        denied,
        nextOwner,
        `${nextOwner}-after-${suffix}`,
        x + 11,
        nextRow(),
        nextAccount(nextOwner)
      );
      const unavailable = filter(
        plan,
        "Unavailable " + suffix,
        "p.action==='fallback'",
        x + 3,
        y + 420
      );
      register(
        unavailable,
        nextOwner,
        `${nextOwner}-quota-${suffix}`,
        x + 4,
        nextRow(),
        nextAccount(nextOwner)
      );
    }
  }
  // Retry an ambiguous POST on its original account. Branches execute
  // sequentially (n8n v1); the next branch gets a fresh quota after any writes.
  const freshRow = nextRow();
  accounts.forEach((owner, i) => {
    const y = 4000 + i * 220;
    const retry = select("Pending " + owner, `!p.trackerId && p.trackingAccount==='${owner}'`, y);
    register(retry, owner, `${owner}-retry`, 1, y, null);
  });
  const fresh = select("New shipments", "!p.trackerId && p.trackingAccount===''", freshRow);
  register(fresh, "primary", "primary", 1, freshRow, nextAccount("primary"));

  return w;
}
