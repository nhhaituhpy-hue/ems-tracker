// Apply only to the private, version-checked workflow exports, never store credentials here.
const edge = (node) => ({ node, type: "main", index: 0 });
function connect(w, from, ...targets) {
  w.connections[from] = { main: targets.map((t) => [edge(t)]) };
}
function add(w, id, name, type, typeVersion, parameters, position, extra = {}) {
  w.nodes.push({
    id,
    name,
    type: "n8n-nodes-base." + type,
    typeVersion,
    parameters,
    position,
    ...extra,
  });
}
function node(w, name) {
  const n = w.nodes.find((n) => n.name === name);
  if (!n) throw Error("Missing " + name);
  return n;
}
export function tracking(w) {
  const gate = "Has shipments";
  if (w.connections["Get Pending Parcels"].main[0][0].node !== "Ship24 Quota")
    throw Error("Unexpected tracking graph");
  for (const n of w.nodes) if (n.position[0] >= -40) n.position[0] += 240;
  add(
    w,
    "ems-has-shipments",
    gate,
    "code",
    2,
    {
      jsCode: `const input=$input.first();
return input.json.parcels?.some(p=>p.trackingNumber) ? [input] : [];`,
    },
    [-40, 0]
  );
  connect(w, "Get Pending Parcels", gate);
  connect(w, gate, "Ship24 Quota");
  node(w, "Plan Requests").parameters.jsCode =
    `const pending = $('Get Pending Parcels').first().json.parcels || [];
const quotas = $input.first().json.data?.quotas || [];
const quota = quotas.find(q=>q.plan?.type === 'per-shipment') ?? (quotas.length===1 && !quotas[0].plan ? quotas[0] : null);
let budget = Number(quota?.quota?.remaining ?? 0);
const out=[];
const checkedAt = new Date().toISOString();
for(const p of pending){
  if(!p.trackingNumber) continue;
  if(!p.trackerId){ if(!Number.isFinite(budget) || budget<1) continue; budget--; }
  out.push({json:{parcelId:p.id,trackingNumber:p.trackingNumber,trackingVersion:p.trackingVersion ?? 0,trackerId:p.trackerId||'',checkedAt}});
}
return out;`;
  // A tracker lookup never registers another shipment. No body on GET.
  const request = node(w, "Ship24 Track");
  request.parameters.method = "={{ $json.trackerId ? 'GET' : 'POST' }}";
  request.parameters.url =
    "={{ $json.trackerId ? 'https://api.ship24.com/public/v1/trackers/' + encodeURIComponent($json.trackerId) + '/results' : 'https://api.ship24.com/public/v1/trackers/track' }}";
  request.parameters.sendBody = "={{ !$json.trackerId }}";
  node(w, "Map Results").parameters.jsCode = String.raw`const plans = $('Plan Requests').all();
const results=$input.all().flatMap(i=>i.json?.data?.trackings ?? []);
const updates=[];
for(const {json:p} of plans){
  const t=results.find(x=>x?.tracker?.trackingNumber===p.trackingNumber && x.tracker.trackerId && (!p.trackerId || x.tracker.trackerId===p.trackerId) && x.shipment?.statusMilestone);
  if(!t)continue;
  const all=Array.isArray(t.events)?t.events:[];
  const keep=all.slice(0,30);
  const posting=all.find(e=>/^(EMA\b|Chấp nhận gửi\b)|Posting\s*\/\s*Collection/i.test(e.status));
  if(posting && !keep.includes(posting)) keep[29]=posting;
  const events=keep.map(e=>({status:e.status||'',datetime:e.occurrenceDatetime||'',location:e.location||'',milestone:e.statusMilestone||''}));
  updates.push({json:{...p,trackerId:t.tracker.trackerId,milestone:t.shipment.statusMilestone,statusCode:t.shipment.statusCode||'',events}});
}
return updates;`;
  return w;
}
// Only the EMS outbox can start an attempt. Mark success AFTER Zalo accepts it:
// a transient bot error must not poison the retry with a false positive.
export function notifier(w, tableId) {
  if (!tableId || w.nodes.some((n) => n.name === "Find Zalo receipt"))
    throw Error("Unexpected notifier");
  node(w, "Build Message").parameters.jsCode = `const body=$('Webhook').first().json.body || {};
const chatId=String($input.first()?.json.value || '');
const event=String(body.event || '');
const text=String(body.summary_text || '').trim();
if(!chatId || !text || !/^[a-f0-9-]{36}$/i.test(body.delivery_id||'')) throw Error('Invalid EMS notification');
return [{json:{chatId,text,event,idempotencyKey:'ems:'+body.delivery_id}}];`;
  const dt = { resource: "row", dataTableId: { __rl: true, value: tableId, mode: "id" } };
  const filter = (keyValue) => ({
    matchType: "allConditions",
    filters: { conditions: [{ keyName: "idempotency_key", condition: "eq", keyValue }] },
  });
  const columns = (key) => ({
    mappingMode: "defineBelow",
    value: { idempotency_key: key, created_at: "={{ $now.toISO() }}" },
  });
  const key = "={{ $('Build Message').first().json.idempotencyKey }}";
  const attempt =
    "={{ $('Build Message').first().json.idempotencyKey + ':attempt:' + $execution.id }}";
  add(
    w,
    "ems-receipt",
    "Find Zalo receipt",
    "dataTable",
    1.1,
    { ...dt, operation: "get", ...filter(key), limit: 1 },
    [400, 0],
    { alwaysOutputData: true }
  );
  add(
    w,
    "ems-dedup",
    "Already sent",
    "if",
    2.3,
    {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 3 },
        conditions: [
          {
            id: "ems-dedup-condition",
            leftValue:
              "={{ $json.idempotency_key === $('Build Message').first().json.idempotencyKey }}",
            rightValue: true,
            operator: { type: "boolean", operation: "true", singleValue: true },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
    [640, 0]
  );
  add(
    w,
    "ems-check",
    "Check attempt",
    "dataTable",
    1.1,
    { ...dt, operation: "rowNotExists", ...filter(attempt) },
    [880, 100]
  );
  add(
    w,
    "ems-claim",
    "Reserve attempt",
    "dataTable",
    1.1,
    { ...dt, operation: "insert", columns: columns(attempt), options: { optimizeBulk: false } },
    [1120, 100]
  );
  const bot = node(w, "Send Zalo Notification");
  bot.position = [1360, 100];
  bot.parameters.chatId = "={{ $('Build Message').first().json.chatId }}";
  bot.parameters.text = "={{ $('Build Message').first().json.text }}";
  add(
    w,
    "ems-ack",
    "Record Zalo success",
    "dataTable",
    1.1,
    { ...dt, operation: "update", ...filter(attempt), columns: columns(key), options: {} },
    [1600, 100],
    { retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 }
  );
  node(w, "Respond").position = [1840, 0];
  connect(w, "Build Message", "Find Zalo receipt");
  connect(w, "Find Zalo receipt", "Already sent");
  connect(w, "Already sent", "Respond", "Check attempt");
  connect(w, "Check attempt", "Reserve attempt");
  connect(w, "Reserve attempt", "Send Zalo Notification");
  connect(w, "Send Zalo Notification", "Record Zalo success");
  connect(w, "Record Zalo success", "Respond");
  return w;
}
