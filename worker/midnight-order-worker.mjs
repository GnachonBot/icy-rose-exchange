/** Midnight Order RP — Cloudflare Worker.
 * Public, name-based reporting (NO logins). Database D1; Discord webhook secret.
 * Production increases reported stock. Withdrawals decrease reported stock.
 * A payment confirmation links to and updates an original sale report.
 * All names and payment statuses are SELF-REPORTED and not identity verification.
 */
const MAX_BODY = 18000;
const MAX_QUANTITY = 1000000;
const MAX_UNIT_PRICE = 1000000000;
const MAX_TOTAL_CENTS = 100000000000000;
const INGREDIENT_COUNT = {meth:5,weed:2,molly:3};
const ITEMS = {meth:"Meth",weed:"Weed",molly:"Molly"};
const allowedPayment = new Set(["paid","unpaid","pending"]);
const ID_PATTERN = /^(?:MO|PC)-\d{8}-[A-Z2-9]{6}$/;
function fail(message,status=422){const err=new Error(message);err.status=status;throw err;}
function assert(ok,message,status=422){if(!ok)fail(message,status);}
function text(raw,max,label,{required=true}={}){
  assert(typeof raw==="string",`Invalid ${label}`);
  const value=raw.trim().replace(/[\x00-\x08\x0B-\x1F\x7F]/g,"");
  assert(value.length<=max,`${label} is too long`);
  if(required)assert(value.length>0,`Enter ${label}`);
  return value;
}
function name(raw){const value=text(raw,50,"RP name");assert(value.length>=2,"Your RP name must be at least 2 characters");return value;}
function ref(raw,prefix="MO"){
  const v=text(raw,32,"report reference").toUpperCase();
  assert(ID_PATTERN.test(v)&&v.startsWith(prefix+"-"),`Invalid ${prefix} report reference`);
  return v;
}
function product(raw,allowMeth=true){assert(Object.prototype.hasOwnProperty.call(INGREDIENT_COUNT,raw) && (allowMeth||raw!=="meth"),"Choose a valid RP product");return raw;}
function integer(raw,label){assert(typeof raw==="number"&&Number.isInteger(raw)&&raw>=1&&raw<=MAX_QUANTITY,`${label} must be a whole number between 1 and ${MAX_QUANTITY}`);return raw;}
function amount(raw,label){assert(typeof raw==="number"&&Number.isFinite(raw)&&raw>=0&&raw<=MAX_QUANTITY,`Invalid ${label}`);assert(Math.abs(raw*1000-Math.round(raw*1000))<.0001,`${label} accepts up to three decimal places`);return raw;}
function unitPrice(raw){assert(typeof raw==="number"&&Number.isFinite(raw)&&raw>=0&&raw<=MAX_UNIT_PRICE,"Unit cost is out of range");assert(Math.abs(raw*100-Math.round(raw*100))<.0001,"Unit cost must have no more than two decimal places");return raw;}
function paymentAmount(raw){assert(typeof raw==="number"&&Number.isFinite(raw)&&raw>=0&&raw<=MAX_TOTAL_CENTS/100,"Payment amount is out of range");assert(Math.abs(raw*100-Math.round(raw*100))<.001,"Payment amount accepts two decimal places");return raw;}
const cents = x => Math.round((x+Number.EPSILON)*100);
const money = n => "$"+(n/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const md = s => String(s).replace(/([*_`~|\\])/g,"\\$1").replace(/@/g,"@\u200b");
function safeNote(raw,label="notes",max=400){return text(raw??"",max,label,{required:false});}
function json(data,status=200,origin="",headers={}){
  const resHeaders={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin",...headers};
  if(origin)resHeaders["Access-Control-Allow-Origin"]=origin;
  return new Response(JSON.stringify(data),{status,headers:resHeaders});
}
function corsHeaders(origin){return {
  "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":"Content-Type","Access-Control-Max-Age":"600", "Vary":"Origin"
};}
async function parseBody(req){
  assert((req.headers.get("Content-Type")||"").includes("application/json"),"Content-Type must be application/json",415);
  const raw=await req.text();assert(raw.length<=MAX_BODY,"Request is too large",413);
  let body;try{body=JSON.parse(raw);}catch{fail("Invalid JSON",400);}
  assert(body&&typeof body==="object"&&!Array.isArray(body),"Invalid request body");return body;
}
function validateProduction(body){
  const id=ref(body.id),actor=name(body.actor),p=product(body.product),made=integer(body.made,"Items made");
  assert(Array.isArray(body.ingredients)&&body.ingredients.length===INGREDIENT_COUNT[p],`${ITEMS[p]} requires exactly ${INGREDIENT_COUNT[p]} ingredient rows`);
  let totalCents=0,hasUsed=false;
  const ingredients=body.ingredients.map((l,i)=>{
    assert(l&&typeof l==="object",`Invalid ingredient ${i+1}`);
    const label=text(l.name,55,`ingredient ${i+1} name`);
    const qty=amount(l.quantity,`ingredient ${i+1} quantity`);
    const cost=unitPrice(l.unitCost);
    if(qty>0)hasUsed=true;
    const subtotal=cents(qty*cost);
    assert(Number.isSafeInteger(subtotal)&&subtotal<=MAX_TOTAL_CENTS,"Ingredient total is too large");
    totalCents+=subtotal;
    return {name:label,quantity:qty,unitCost:cost,lineCents:subtotal};
  });
  assert(hasUsed,"Enter an amount used for at least one ingredient");
  assert(Number.isSafeInteger(totalCents)&&totalCents<=MAX_TOTAL_CENTS,"Total cost is too large");
  assert(typeof body.clientTotal==="number"&&Math.abs(cents(body.clientTotal)-totalCents)<=1,"Client/server totals do not match. Check the ingredient prices.");
  return {id,actor,product:p,made,ingredients,totalCents,batchLabel:safeNote(body.batchLabel,"batch label",65),notes:safeNote(body.notes)};
}
function validateWithdrawal(body){
  const id=ref(body.id),actor=name(body.actor),p=product(body.product,false),action=body.action;
  assert(action==="sell"||action==="use","Choose selling or using");
  const quantity=integer(body.quantity,"Quantity taken");
  const price=action==="sell"?unitPrice(body.unitPrice):0;
  const paymentStatus=action==="sell"?body.paymentStatus:"na";
  assert(action!=="sell"||allowedPayment.has(paymentStatus),"Choose paid, unpaid, or pending");
  const totalCents=cents(price*quantity);
  assert(Number.isSafeInteger(totalCents)&&totalCents<=MAX_TOTAL_CENTS,"Sale total is too large");
  return {id,actor,product:p,action,quantity,unitPrice:price,totalCents,paymentStatus,
    destination:safeNote(body.destination,"destination",75),notes:safeNote(body.notes)};
}
function validatePayment(body){
  const id=ref(body.id,"PC"),actor=name(body.actor),relatedId=ref(body.reportId);
  const paymentStatus=body.paymentStatus;
  assert(paymentStatus==="paid"||paymentStatus==="unpaid","Choose Paid or Not paid");
  const amountPaid=body.amountPaid===null||body.amountPaid===undefined?null:paymentAmount(body.amountPaid);
  return {id,actor,relatedId,paymentStatus,amountPaidCents:amountPaid===null?null:cents(amountPaid),note:safeNote(body.note,"confirmation note",100),notes:safeNote(body.notes)};
}
async function postDiscord(env,embed){
  if(!env.DISCORD_WEBHOOK_URL)return false;
  const body={username:"Midnight Order • RP Reports",allowed_mentions:{parse:[]},embeds:[embed]};
  try{const response=await fetch(env.DISCORD_WEBHOOK_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});return response.ok;}
  catch(error){console.error("Discord delivery error",String(error));return false;}
}
function baseEmbed(title,color,fields,description=""){
  return {title,description:description.slice(0,3900),color,fields:fields.slice(0,25),timestamp:new Date().toISOString(),footer:{text:"MIDNIGHT ORDER • RP ONLY • Self-reported records"}};
}
const F=(name,value,inline=false)=>({name,value:String(value||"—").slice(0,1024),inline});
function productionEmbed(d){
  const items=d.ingredients.map(i=>`• **${md(i.name)}** — ${i.quantity} × ${money(cents(i.unitCost))} = **${money(i.lineCents)}**`).join("\n");
  const fields=[F("Reported by",md(d.actor),true),F("Items made",String(d.made),true),F("Total spent",money(d.totalCents),true),F("Cost per item",money(Math.round(d.totalCents/d.made)),true),F("Reported stock change",`+${d.made} ${ITEMS[d.product]}`,true),F("Reference",d.id,true)];
  if(d.batchLabel)fields.push(F("Batch",md(d.batchLabel)));
  if(d.notes)fields.push(F("Notes",md(d.notes)));
  return baseEmbed(`🌙 MIDNIGHT ORDER • ${ITEMS[d.product].toUpperCase()} PRODUCTION`,0x9A60C8,fields,`**Ingredient spending**\n${items}`);
}
function withdrawalEmbed(d){
  const selling=d.action==="sell",paymentText={paid:"✅ PAID",unpaid:"❌ NOT PAID",pending:"⏳ PENDING",na:"N/A"}[d.paymentStatus];
  const fields=[F("Reported by",md(d.actor),true),F("Product",ITEMS[d.product],true),F("Quantity out",String(d.quantity),true),F("Purpose",selling?"Taken to sell":"Taken for use",true),F("Stock change",`−${d.quantity} ${ITEMS[d.product]}`,true),F("Reference",d.id,true)];
  if(selling){fields.push(F("Price per item",money(cents(d.unitPrice)),true));fields.push(F("Expected total",money(d.totalCents),true));fields.push(F("Payment status",paymentText,true));}
  if(d.destination)fields.push(F("Recipient / destination",md(d.destination)));
  if(d.notes)fields.push(F("Notes",md(d.notes)));
  return baseEmbed(`↗ MIDNIGHT ORDER • ${ITEMS[d.product].toUpperCase()} ${selling?"TAKEN TO SELL":"TAKEN FOR USE"}`,selling?0xA56CC1:0x77728B,fields, selling?`**Sale status: ${paymentText}**\nReference this report ID when confirming payment.`:"Stock taken for RP use. No payment required.");
}
function paymentEmbed(d,original){
  const paid=d.paymentStatus==="paid";
  const fields=[F("Submitted by",md(d.actor),true),F("New status",paid?"✅ PAID":"❌ NOT PAID",true),F("Original report",original.id,true),F("Product",ITEMS[original.product],true),F("Original withdrawal",`${original.quantity} units`,true),F("Expected sale total",money(original.total_cents),true),F("Amount reportedly paid",d.amountPaidCents===null?"Not specified":money(d.amountPaidCents),true),F("Confirmation ID",d.id,true)];
  if(d.note)fields.push(F("Paid to / confirmation note",md(d.note)));
  if(d.notes)fields.push(F("Notes",md(d.notes)));
  return baseEmbed(`🌙 MIDNIGHT ORDER • PAYMENT ${paid?"CONFIRMED":"NOT PAID"}`,paid?0x5FAE86:0xC17880,fields,"Payment status has been **self-reported** and linked to the original stock-out report. This does not verify a bank or in-game transfer.");
}
const INSERT = `INSERT INTO reports(id,type,product,actor,action,quantity,movement,total_cents,payment_status,related_id,amount_paid_cents,details_json)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`;
async function existingReport(env,id){return await env.DB.prepare("SELECT id,discord_status,type FROM reports WHERE id=?").bind(id).first();}
async function insertOne(env,args){
  try{await env.DB.prepare(INSERT).bind(...args).run();return {inserted:true};}
  catch(error){const exists=await existingReport(env,args[0]);if(exists)return {inserted:false,existing:exists};throw error;}
}
async function finish(env,id,embed,origin){
  const posted=await postDiscord(env,embed);
  await env.DB.prepare("UPDATE reports SET discord_status=? WHERE id=?").bind(posted?"posted":"failed",id).run();
  return json({ok:true,recorded:true,discordPosted:posted,reportId:id},200,origin);
}
function duplicateResponse(existing,id,origin){return json({ok:true,recorded:true,discordPosted:existing.discord_status==="posted",alreadyProcessed:true,reportId:id},200,origin);}
async function handleProduction(env,body,origin){
  const d=validateProduction(body);
  const result=await insertOne(env,[d.id,"production",d.product,d.actor,"",d.made,d.made,d.totalCents,"na",null,null,JSON.stringify(d)]);
  if(!result.inserted)return duplicateResponse(result.existing,d.id,origin);
  return finish(env,d.id,productionEmbed(d),origin);
}
async function handleWithdrawal(env,body,origin){
  const d=validateWithdrawal(body);
  const result=await insertOne(env,[d.id,"withdrawal",d.product,d.actor,d.action,d.quantity,-d.quantity,d.totalCents,d.paymentStatus,null,null,JSON.stringify(d)]);
  if(!result.inserted)return duplicateResponse(result.existing,d.id,origin);
  return finish(env,d.id,withdrawalEmbed(d),origin);
}
async function handlePayment(env,body,origin){
  const d=validatePayment(body);
  const existing=await existingReport(env,d.id);
  if(existing)return duplicateResponse(existing,d.id,origin);
  const original=await env.DB.prepare("SELECT id,type,product,action,quantity,total_cents FROM reports WHERE id=?").bind(d.relatedId).first();
  assert(original&&original.type==="withdrawal"&&original.action==="sell","This reference is not a recorded sale. Use the ID from Stock taken out.",404);
  try{
    await env.DB.batch([
      env.DB.prepare(INSERT).bind(d.id,"payment",original.product,d.actor,"",0,0,d.amountPaidCents||0,d.paymentStatus,d.relatedId,d.amountPaidCents,JSON.stringify(d)),
      env.DB.prepare("UPDATE reports SET payment_status=? WHERE id=? AND type='withdrawal' AND action='sell'").bind(d.paymentStatus,d.relatedId)
    ]);
  }catch(error){const old=await existingReport(env,d.id);if(old)return duplicateResponse(old,d.id,origin);throw error;}
  return finish(env,d.id,paymentEmbed(d,original),origin);
}
async function state(env,origin){
  const sums=await env.DB.prepare("SELECT product,COALESCE(SUM(movement),0) AS balance FROM reports WHERE type IN ('production','withdrawal') GROUP BY product").all();
  const totals={meth:0,weed:0,molly:0};
  for(const r of sums.results||[])if(r.product in totals)totals[r.product]=Number(r.balance)||0;
  const unpaid=await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE type='withdrawal' AND action='sell' AND payment_status IN ('pending','unpaid')").first();
  const list=await env.DB.prepare("SELECT id,type,product,actor,action,quantity,movement,total_cents,payment_status,related_id,amount_paid_cents,created_at,discord_status FROM reports ORDER BY created_at DESC,id DESC LIMIT 100").all();
  const reports=(list.results||[]).map(r=>({id:r.id,type:r.type,product:r.product,actor:r.actor,action:r.action,quantity:r.quantity,movement:r.movement,totalCents:r.total_cents,paymentStatus:r.payment_status,relatedId:r.related_id,amountPaidCents:r.amount_paid_cents,createdAt:r.created_at?.includes("T")?r.created_at:r.created_at?.replace(" ","T")+"Z",discordPosted:r.discord_status==="posted"}));
  return json({ok:true,totals,pending:Number(unpaid?.n)||0,reports},200,origin);
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);const path=url.pathname.replace(/\/+$/g,"")||"/";
    const origin=request.headers.get("Origin")||"";
    const allowed=String(env.ALLOWED_ORIGIN||"").replace(/\/+$/g,"");
    if(path==="/api/health" && request.method==="GET" && !origin){return json({ok:true,database:!!env.DB,discord:!!env.DISCORD_WEBHOOK_URL,originConfigured:!!allowed});}
    if(!allowed||origin!==allowed)return json({ok:false,error:"Origin is not allowed. Configure ALLOWED_ORIGIN to the GitHub Pages website's origin."},403);
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders(origin)});
    const routes={"/api/health":"GET","/api/state":"GET","/api/production":"POST","/api/withdrawal":"POST","/api/payment":"POST"};
    if(!routes[path])return json({ok:false,error:"Route not found"},404,origin);
    if(request.method!==routes[path])return json({ok:false,error:"Method not allowed"},405,origin);
    if(path==="/api/health")return json({ok:true,database:!!env.DB,discord:!!env.DISCORD_WEBHOOK_URL},200,origin);
    if(!env.DB)return json({ok:false,error:"D1 database not connected. Add binding DB and run schema.sql."},503,origin);
    try{
      if(path==="/api/state")return await state(env,origin);
      if(!env.DISCORD_WEBHOOK_URL)return json({ok:false,error:"Set DISCORD_WEBHOOK_URL in the Worker secrets first."},503,origin);
      const body=await parseBody(request);
      if(path==="/api/production")return await handleProduction(env,body,origin);
      if(path==="/api/withdrawal")return await handleWithdrawal(env,body,origin);
      if(path==="/api/payment")return await handlePayment(env,body,origin);
      return json({ok:false,error:"Unknown route"},404,origin);
    }catch(error){
      const message=String(error.message||error);
      if(/no such table|D1_ERROR|SQLITE_ERROR/i.test(message))return json({ok:false,error:"Database setup incomplete. Run worker/schema.sql in Cloudflare D1."},503,origin);
      return json({ok:false,error:message.slice(0,210)},error.status||422,origin);
    }
  }
};
