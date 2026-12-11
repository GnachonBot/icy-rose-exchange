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
// v2 public RP ledger: cash is an accounting *record*, not a bank integration.
const MO2_PRODUCTS = {meth:'Meth',weed:'Weed',molly:'Molly',coke:'Coke'};
const MO2_WAGES = {meth:10000,molly:10000,weed:0,coke:50000}; // Coke is $500 per run/report; others per batch
const MO2_FIXED_YIELD = {meth:12,molly:10};
const MO2_MOLLY_BUY_CENTS = 10000; // $100 per pill
const MO2_RECIPES = {
  meth:['ing:preservative','ing:bulk_gelatin','ing:caffeine_pills','ing:baggie','ing:vacuum_seal'],
  weed:['ing:water','ing:plant_nutrition'],
  molly:['product:meth','ing:pill_bottle','product:coke'],
  coke:['ing:powdered_milk','ing:brick']
};
const MO2_SKUS = new Set([...Object.values(MO2_RECIPES).flat(),'product:weed','product:molly']);
const MO2_EVENT_INSERT = `INSERT INTO mo_events(id,kind,product,actor,action,quantity,amount_cents,bank_delta_cents,payment_status,related_id,details_json)
VALUES(?,?,?,?,?,?,?,?,?,?,?)`;
const MO2_STOCK_INSERT = 'INSERT INTO mo_stock_moves(event_id,sku,delta) VALUES(?,?,?)';
const MO2_MAX_COST = 100000000000; // $1 billion cents
function mo2Cents(value,label='Amount'){
  assert(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=MO2_MAX_COST/100,`${label} must be a non-negative amount`);
  assert(Math.abs(value*100-Math.round(value*100))<0.0001,`${label} must use two decimal places or fewer`);
  return Math.round(value*100);
}
function mo2Count(x,label='Quantity',allowZero=false){
  assert(typeof x==='number'&&Number.isFinite(x)&&x>= (allowZero?0:0.001)&&x<=1000000,`Invalid ${label}`);
  assert(Math.abs(x*1000-Math.round(x*1000))<0.00001,`${label} accepts at most 3 decimal places`);
  return x;
}
function mo2Product(p){assert(p in MO2_PRODUCTS,'Choose Meth, Weed, Molly or Coke');return p;}
function mo2Sku(s){assert(typeof s==='string'&&MO2_SKUS.has(s),'Unknown stock ingredient or product');return s;}
function mo2Status(raw){assert(['paid','pending','unpaid'].includes(raw),'Choose paid, pending or unpaid');return raw;}
function mo2Text(raw,max,label,required=false){return text(raw??'',max,label,{required});}
function mo2Rows(raw,skus=null){
  assert(Array.isArray(raw)&&raw.length>=1&&raw.length<=20,'Choose between 1 and 20 stock items');
  const seen=new Set();let total=0;
  const items=raw.map((o,i)=>{
    assert(o&&typeof o==='object',`Invalid item ${i+1}`);
    const sku=mo2Sku(o.sku);
    assert(!skus||skus.includes(sku),`Ingredient ${sku} is not in this recipe`);
    assert(!seen.has(sku),'An item appears twice');seen.add(sku);
    const name=mo2Text(o.name,55,'item name',true);
    const quantity=mo2Count(o.quantity,'Item quantity');
    const unitCents=mo2Cents(o.unitCost,'Unit cost');
    const lineCents=Math.round(quantity*unitCents);
    assert(Number.isSafeInteger(lineCents),'Total is too large');total+=lineCents;
    return {sku,name,quantity,unitCents,lineCents};
  });
  assert(total<=MO2_MAX_COST,'Total spending too large');
  return {items,total};
}
function mo2NewId(raw){return ref(raw);}
function mo2Money(n){return money(n);}
function mo2Signed(n){return (n<0?'-':'+')+mo2Money(Math.abs(n));}
function mo2Receipt(title,d,summary,stock='',details=''){
  const fields=[F('Reported by',md(d.actor),true),F('Reference',d.id,true),F('Joint bank',summary,true)];
  if(stock)fields.push(F('Stock change',stock));
  if(d.relatedId)fields.push(F('Related report',d.relatedId));
  if(d.notes)fields.push(F('Notes',md(d.notes)));
  return baseEmbed('🌙 MIDNIGHT ORDER • '+title,0x9460B3,fields,details);
}
function mo2ItemLines(items){return items.map(x=>`• **${md(x.name)}** — ${x.quantity} × ${mo2Money(x.unitCents)} = **${mo2Money(x.lineCents)}**`).join('\n').slice(0,3800);}
function mo2StockDescription(moves){return moves.map(x=>`${x.delta>0?'+':''}${x.delta} ${x.sku.replace(/^(ing|product):/,'')}`).join(' • ').slice(0,1024);}
async function mo2Existing(env,id){return env.DB.prepare('SELECT id,discord_status FROM mo_events WHERE id=?').bind(id).first();}
function mo2Duplicate(x,id,origin){return json({ok:true,recorded:true,reportId:id,alreadyProcessed:true,discordPosted:x.discord_status==='posted'},200,origin);}
async function mo2Commit(env,d,moves,embed,origin){
  const old=await mo2Existing(env,d.id);if(old)return mo2Duplicate(old,d.id,origin);
  const insert=env.DB.prepare(MO2_EVENT_INSERT).bind(d.id,d.kind,d.product||'',d.actor,d.action||'',d.quantity||0,d.amountCents||0,d.bankDelta||0,d.status||'na',d.relatedId||null,JSON.stringify(d));
  const stmts=[insert,...moves.filter(x=>x.delta!==0).map(x=>env.DB.prepare(MO2_STOCK_INSERT).bind(d.id,x.sku,x.delta))];
  try{await env.DB.batch(stmts);}catch(err){const existing=await mo2Existing(env,d.id);if(existing)return mo2Duplicate(existing,d.id,origin);throw err;}
  const sent=await postDiscord(env,embed);
  await env.DB.prepare('UPDATE mo_events SET discord_status=? WHERE id=?').bind(sent?'posted':'failed',d.id).run();
  return json({ok:true,recorded:true,reportId:d.id,discordPosted:sent,bankDeltaCents:d.bankDelta||0,stockUpdated:moves.length>0},200,origin);
}
async function mo2Production(env,body,origin){
  const p=mo2Product(body.product),batches=integer(body.batches,'Batches completed'),made=integer(body.made,'Items made');
  if(MO2_FIXED_YIELD[p])assert(made===batches*MO2_FIXED_YIELD[p],`Each ${MO2_PRODUCTS[p]} batch produces ${MO2_FIXED_YIELD[p]} items`);
  // Coke runs log finished Coke and pay $500; Powdered Milk and Brick remain separately tracked stock.
  const cokeRun=p==='coke';
  if(cokeRun)assert(batches===1,'One Coke run per report. Enter the total Coke received.');
  if(cokeRun)assert(Array.isArray(body.ingredients)&&body.ingredients.length===0,'Coke runs no longer use ingredient rows. Refresh the site.');
  const {items,total}=cokeRun?{items:[],total:0}:mo2Rows(body.ingredients,MO2_RECIPES[p]);
  if(!cokeRun)assert(items.length===MO2_RECIPES[p].length,'The complete recipe is required');
  const wage=p==='coke'?MO2_WAGES.coke:MO2_WAGES[p]*batches;
  const d={id:mo2NewId(body.id),kind:'production',actor:name(body.actor),product:p,batches,made,quantity:made,items,totalCents:total,amountCents:wage,bankDelta:0,status:wage?'pending':'na',notes:mo2Text(body.notes,400,'Notes'),batchLabel:mo2Text(body.batchLabel,65,'Batch label')};
  const moves=[...items.map(x=>({sku:x.sku,delta:-x.quantity})),{sku:'product:'+p,delta:made}];
  const desc=cokeRun
    ? `**Coke run completed**\n**Coke collected:** ${made}\n**Crew payment owed:** ${mo2Money(wage)} (flat $500 per run)\nPowdered Milk and Brick stay in tracked inventory; this report does not consume them.`
    : `${mo2ItemLines(items)}\n\n**Batches:** ${batches} • **Made:** ${made}\n**Ingredient value:** ${mo2Money(total)} • **Cost/item:** ${mo2Money(Math.round(total/made))}\n**Work payment owed:** ${mo2Money(wage)} (not yet deducted from bank)`;
  const embed=mo2Receipt(cokeRun?'COKE RUN COMPLETED':`${MO2_PRODUCTS[p].toUpperCase()} BATCH MADE`,d,`No bank deduction • wage ${wage?'pending':'N/A'}`,mo2StockDescription(moves),desc);
  return mo2Commit(env,d,moves,embed,origin);
}
async function mo2Supplies(env,body,origin){
  const {items,total}=mo2Rows(body.items),status=mo2Status(body.paymentStatus);
  const d={id:mo2NewId(body.id),kind:'supplies',actor:name(body.actor),product:'',items,totalCents:total,amountCents:total,bankDelta:status==='paid'?-total:0,status,notes:mo2Text(body.notes,400,'Notes'),vendor:mo2Text(body.vendor,80,'Seller')};
  const moves=items.map(x=>({sku:x.sku,delta:x.quantity}));
  const embed=mo2Receipt('SUPPLIES PURCHASE RECEIPT',d,`${status.toUpperCase()} ${d.bankDelta?mo2Signed(d.bankDelta):'• pending bank payout'}`,mo2StockDescription(moves),`**Items bought**\n${mo2ItemLines(items)}\n\n**TOTAL:** ${mo2Money(total)}${d.vendor?`\n**Bought from:** ${md(d.vendor)}`:''}`);
  return mo2Commit(env,d,moves,embed,origin);
}
async function mo2MollyBuy(env,body,origin){
  // This is a SALE of existing group stock to a member, not buying stock from the member.
  assert(!Object.prototype.hasOwnProperty.call(body,'addStock'),'This is now a Molly sale. Refresh the website to use the updated form.');
  const quantity=integer(body.quantity,'Molly pill quantity'),status=mo2Status(body.paymentStatus);
  const total=quantity*MO2_MOLLY_BUY_CENTS;
  assert(total<=MO2_MAX_COST,'Molly sale value too large');
  const d={id:mo2NewId(body.id),kind:'molly_buy',actor:name(body.actor),product:'molly',action:'sale',quantity,unitCents:MO2_MOLLY_BUY_CENTS,amountCents:total,bankDelta:status==='paid'?total:0,status,source:mo2Text(body.source,80,'Sold to'),notes:mo2Text(body.notes,400,'Notes')};
  const moves=[{sku:'product:molly',delta:-quantity}];
  const desc=`**${quantity} Molly pills × $100 = ${mo2Money(total)}**\nSold FROM shared group stock to a member.\n${d.source?'**Member buying:** '+md(d.source):''}\n${status==='paid'?'**Payment received and added to the joint bank.**':'**Payment still owed to the group.**'}`;
  return mo2Commit(env,d,moves,mo2Receipt('MOLLY SOLD TO MEMBER • $100 EACH',d,status.toUpperCase()+' '+(d.bankDelta?mo2Signed(d.bankDelta):'• money owed TO group'),mo2StockDescription(moves),desc),origin);
}
async function mo2Withdrawal(env,body,origin){
  const p=mo2Product(body.product),action=body.action;
  assert(action==='sell'||action==='use','Choose sell or use');
  const quantity=integer(body.quantity,'Stock taken out');
  const unitCents=action==='sell'?mo2Cents(body.unitPrice,'Sale price'):0;
  const total=quantity*unitCents;
  assert(total<=MO2_MAX_COST,'Sale total too large');
  const status=action==='sell'?mo2Status(body.paymentStatus):'na';
  const d={id:mo2NewId(body.id),kind:'withdrawal',actor:name(body.actor),product:p,action,quantity,unitCents,amountCents:total,bankDelta:status==='paid'?total:0,status,recipient:mo2Text(body.recipient,80,'Recipient'),notes:mo2Text(body.notes,400,'Notes')};
  const moves=[{sku:'product:'+p,delta:-quantity}];
  return mo2Commit(env,d,moves,mo2Receipt(`${MO2_PRODUCTS[p].toUpperCase()} TAKEN TO ${action==='sell'?'SELL':'USE'}`,d,action==='use'?'No bank movement':`${status.toUpperCase()} ${d.bankDelta?mo2Signed(d.bankDelta):'• awaiting sale money'}`,mo2StockDescription(moves),`${quantity} ${MO2_PRODUCTS[p]} • ${action==='sell'?'Expected sale '+mo2Money(total):'RP use / no payment'}${d.recipient?'\n**Recipient:** '+md(d.recipient):''}`),origin);
}
async function mo2Bank(env,body,origin){
  const action=body.action;
  if(action==='set'){
    // Set a recorded amount via an auditable delta, not by deleting old ledger history.
    const total=mo2Cents(body.amount,'New bank balance');
    const expected=body.expectedBalanceCents;
    assert(Number.isSafeInteger(expected),'Refresh the bank page before setting its balance',409);
    const d={id:mo2NewId(body.id),kind:'bank',actor:name(body.actor),product:'',action:'set',amountCents:total,bankDelta:0,status:'paid',reason:mo2Text(body.reason,180,'Reason',true),notes:mo2Text(body.notes,400,'Notes')};
    const old=await mo2Existing(env,d.id);if(old)return mo2Duplicate(old,d.id,origin);
    const current=await env.DB.prepare('SELECT COALESCE(SUM(bank_delta_cents),0) AS balance FROM mo_events').first();
    const previous=Number(current?.balance)||0;
    assert(previous===expected,'The bank balance changed. Refresh and try again.',409);
    d.previousBalanceCents=previous;d.targetBalanceCents=total;d.bankDelta=total-previous;
    // Atomic conditional INSERT protects against adjustments based on stale browser values.
    const sql=MO2_EVENT_INSERT.replace('VALUES(?,?,?,?,?,?,?,?,?,?,?)','SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ?=(SELECT COALESCE(SUM(bank_delta_cents),0) FROM mo_events)');
    try{
      const result=await env.DB.prepare(sql).bind(d.id,d.kind,d.product,d.actor,d.action,0,d.amountCents,d.bankDelta,d.status,null,JSON.stringify(d),expected).run();
      assert(result.meta?.changes===1,'The bank balance changed. Refresh and try again.',409);
    }catch(error){
      const duplicate=await mo2Existing(env,d.id);if(duplicate)return mo2Duplicate(duplicate,d.id,origin);
      throw error;
    }
    const embed=mo2Receipt('JOINT BANK • EXACT BALANCE SET',d,mo2Signed(d.bankDelta),'',`**Old balance:** ${mo2Money(previous)}\n**New balance:** ${mo2Money(total)}\n**Adjustment:** ${mo2Signed(d.bankDelta)}\n**Reason:** ${md(d.reason)}\nAll previous transactions are preserved.`);
    const sent=await postDiscord(env,embed);
    await env.DB.prepare('UPDATE mo_events SET discord_status=? WHERE id=?').bind(sent?'posted':'failed',d.id).run();
    return json({ok:true,recorded:true,reportId:d.id,discordPosted:sent,bankDeltaCents:d.bankDelta},200,origin);
  }
  assert(action==='deposit'||action==='withdraw','Choose a bank deposit or withdrawal');
  const total=mo2Cents(body.amount,'Bank amount');assert(total>0,'Enter a positive amount');
  const d={id:mo2NewId(body.id),kind:'bank',actor:name(body.actor),product:'',action,amountCents:total,bankDelta:action==='deposit'?total:-total,status:'paid',reason:mo2Text(body.reason,180,'Reason',true),notes:mo2Text(body.notes,400,'Notes')};
  const embed=mo2Receipt('JOINT BANK • '+action.toUpperCase(),d,mo2Signed(d.bankDelta),'',`**Reason:** ${md(d.reason)}\n**Bank change:** ${mo2Signed(d.bankDelta)}`);
  return mo2Commit(env,d,[],embed,origin);
}
async function mo2Stock(env,body,origin){
  const sku=mo2Sku(body.sku),delta=body.delta;
  assert(typeof delta==='number'&&Number.isFinite(delta)&&Math.abs(delta)>=.001&&Math.abs(delta)<=1000000&&Math.abs(delta*1000-Math.round(delta*1000))<0.00001,'Enter a non-zero stock adjustment');
  const d={id:mo2NewId(body.id),kind:'stock',actor:name(body.actor),product:sku.startsWith('product:')?sku.slice(8):'',sku,quantity:delta,delta,amountCents:0,bankDelta:0,status:'na',reason:mo2Text(body.reason,180,'Reason',true),notes:mo2Text(body.notes,400,'Notes')};
  return mo2Commit(env,d,[{sku,delta}],mo2Receipt('STOCK CORRECTION',d,'No bank movement',mo2StockDescription([{sku,delta}]),`**Reason:** ${md(d.reason)}`),origin);
}
function mo2BankSign(k){return k==='withdrawal'?1:-1;}
async function mo2Payment(env,body,origin){
  const d={id:ref(body.id,'PC'),kind:'payment',actor:name(body.actor),relatedId:ref(body.reportId),status:body.paymentStatus,notes:mo2Text(body.notes,400,'Notes')};
  assert(d.status==='paid'||d.status==='unpaid','Choose Paid or Not paid');
  const old=await mo2Existing(env,d.id);if(old)return mo2Duplicate(old,d.id,origin);
  const target=await env.DB.prepare('SELECT id,kind,product,actor,action,amount_cents,payment_status FROM mo_events WHERE id=?').bind(d.relatedId).first();
  assert(target&&['production','supplies','molly_buy','withdrawal'].includes(target.kind),'Use a valid production, supplies, Molly member sale or stock sale reference.',404);
  assert(target.kind!=='withdrawal'||target.action==='sell','Only sales can have payment confirmations');
  assert(Number(target.amount_cents)>0,'The referenced report has no payment due');
  assert(target.payment_status!=='na','This report does not require payment');
  const sign=(target.kind==='withdrawal'||(target.kind==='molly_buy'&&target.action==='sale'))?1:-1;
  const previous=target.payment_status==='paid'?sign*Number(target.amount_cents):0;
  const next=d.status==='paid'?sign*Number(target.amount_cents):0;
  d.bankDelta=next-previous;d.amountCents=Number(target.amount_cents);d.action='confirm';d.product=target.product||'';
  const insert=env.DB.prepare(MO2_EVENT_INSERT).bind(d.id,d.kind,d.product,d.actor,d.action,0,d.amountCents,d.bankDelta,d.status,d.relatedId,JSON.stringify(d));
  const update=env.DB.prepare('UPDATE mo_events SET payment_status=? WHERE id=? AND payment_status=?').bind(d.status,d.relatedId,target.payment_status);
  try{const results=await env.DB.batch([insert,update]);assert(results[1]?.meta?.changes===1,'Payment status changed. Refresh and try again.',409);}
  catch(e){const existing=await mo2Existing(env,d.id);if(existing)return mo2Duplicate(existing,d.id,origin);throw e;}
  const embed=mo2Receipt(`PAYMENT ${d.status.toUpperCase()}`,d,mo2Signed(d.bankDelta),'',`**Original report:** ${d.relatedId}\n**Obligation:** ${mo2Money(d.amountCents)}\n**Previous status:** ${target.payment_status}\n**New status:** ${d.status}\n**Bank ledger movement:** ${mo2Signed(d.bankDelta)}\nNo live bank transfer is made.`);
  const sent=await postDiscord(env,embed);await env.DB.prepare('UPDATE mo_events SET discord_status=? WHERE id=?').bind(sent?'posted':'failed',d.id).run();
  return json({ok:true,recorded:true,reportId:d.id,discordPosted:sent,bankDeltaCents:d.bankDelta},200,origin);
}
// Delete an RP test report and its linked confirmations atomically.
// Stock and bank figures are sums, so removing the underlying event and its stock moves
// recomputes totals without a second reversal transaction. A zero-value audit event
// remains to identify who deleted it, and Discord receives a removal receipt.
async function mo4DeleteReport(env,body,origin){
  const deletionId=mo2NewId(body.id),actor=name(body.actor);
  const requested=ref(body.reportId,String(body.reportId||'').startsWith('PC-')?'PC':'MO');
  const reason=mo2Text(body.reason,180,'Deletion reason',true);
  assert(body.confirm==='DELETE','Type DELETE to confirm report removal');
  const already=await mo2Existing(env,deletionId);if(already)return mo2Duplicate(already,deletionId,origin);
  let row=await env.DB.prepare('SELECT * FROM mo_events WHERE id=?').bind(requested).first();
  let scope='event';
  if(row){
    assert(row.action!=='deleted','Deletion audit records cannot be removed',409);
    if(row.kind==='payment'&&row.related_id){
      const parent=await env.DB.prepare('SELECT * FROM mo_events WHERE id=?').bind(row.related_id).first();
      if(parent&&parent.action!=='deleted')row=parent;
    }
  }else{
    row=await env.DB.prepare('SELECT * FROM reports WHERE id=?').bind(requested).first();
    scope='legacy';
    if(row?.type==='payment'&&row.related_id){
      const parent=await env.DB.prepare('SELECT * FROM reports WHERE id=?').bind(row.related_id).first();
      if(parent)row=parent;
    }
    if(!row){
      row=await env.DB.prepare('SELECT * FROM mo_d_collections WHERE id=?').bind(requested).first();
      scope='d_collection';
    }
  }
  assert(row,'Report was not found. Refresh report history.',404);
  const relatedId=row.id;
  const related=scope==='event'
    ?(await env.DB.prepare("SELECT * FROM mo_events WHERE kind='payment' AND related_id=?").bind(relatedId).all()).results||[]
    :scope==='legacy'?(await env.DB.prepare("SELECT * FROM reports WHERE type='payment' AND related_id=?").bind(relatedId).all()).results||[]:[];
  const moves=scope==='event'?(await env.DB.prepare('SELECT sku,delta FROM mo_stock_moves WHERE event_id=?').bind(relatedId).all()).results||[]:[];
  const oldBank=scope==='event'?(Number(row.bank_delta_cents)||0)+related.reduce((n,x)=>n+(Number(x.bank_delta_cents)||0),0):0;
  const reverseMoves=scope==='event'?moves.map(x=>({sku:x.sku,delta:-Number(x.delta)})):scope==='legacy'&&Number(row.movement)?[{sku:'product:'+row.product,delta:-Number(row.movement)}]:[];
  const oldType=scope==='event'?row.kind:scope==='legacy'?row.type:'D collection';
  const details={id:deletionId,kind:'stock',actor,action:'deleted',relatedId,deletedKind:oldType,deletedScope:scope,deletedActor:row.actor,deletedAt:new Date().toISOString(),reason,deletedReport:row,linkedPayments:related,stockReversal:reverseMoves,bankReversalCents:-oldBank};
  // An audit row is written first if and only if the target still exists. D1.batch is transactional.
  const sourceTable=scope==='event'?'mo_events':scope==='legacy'?'reports':'mo_d_collections';
  const insertAudit=MO2_EVENT_INSERT.replace('VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    `SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM ${sourceTable} WHERE id=?)`);
  const statements=[env.DB.prepare(insertAudit).bind(deletionId,'stock','',actor,'deleted',0,0,0,'na',relatedId,JSON.stringify(details),relatedId)];
  if(scope==='event'){
    statements.push(env.DB.prepare('DELETE FROM mo_stock_moves WHERE event_id=? OR event_id IN (SELECT id FROM mo_events WHERE kind=\'payment\' AND related_id=?)').bind(relatedId,relatedId));
    statements.push(env.DB.prepare("DELETE FROM mo_events WHERE kind='payment' AND related_id=?").bind(relatedId));
    statements.push(env.DB.prepare('DELETE FROM mo_events WHERE id=?').bind(relatedId));
  }else if(scope==='legacy'){
    statements.push(env.DB.prepare("DELETE FROM reports WHERE type='payment' AND related_id=?").bind(relatedId));
    statements.push(env.DB.prepare('DELETE FROM reports WHERE id=?').bind(relatedId));
  }else{
    statements.push(env.DB.prepare('DELETE FROM mo_d_collections WHERE id=?').bind(relatedId));
    // Do not resurrect an already-overdue reminder from an earlier deleted/old D timer.
    statements.push(env.DB.prepare('UPDATE mo_d_collections SET reminded_at=? WHERE due_at<=? AND reminded_at IS NULL').bind(details.deletedAt,details.deletedAt));
  }
  let results;
  try{results=await env.DB.batch(statements);}
  catch(error){const old=await mo2Existing(env,deletionId);if(old)return mo2Duplicate(old,deletionId,origin);throw error;}
  assert(results[0]?.meta?.changes===1,'This report was already removed. Refresh history.',409);
  const msg=[`**Deleted reference:** ${relatedId}`,`**Type:** ${md(oldType)}`,`**Originally reported by:** ${md(row.actor)}`,
    `**Deleted by:** ${md(actor)}`,`**Reason:** ${md(reason)}`,
    `**Linked payment confirmations removed:** ${related.length}`,`**Bank effect removed:** ${mo2Signed(-oldBank)}`,
    reverseMoves.length?'**Stock effects removed:** '+mo2StockDescription(reverseMoves):'**Stock effects removed:** none',
    'The original record was removed from the active ledger; this deletion audit remains. Earlier Discord receipts are not deleted.'].join('\n');
  const audit={id:deletionId,actor,relatedId,notes:reason};
  const embed=mo2Receipt('REPORT DELETED',audit,'Stock and bank recalculated','',msg);
  const sent=await postDiscord(env,embed);
  await env.DB.prepare('UPDATE mo_events SET discord_status=? WHERE id=?').bind(sent?'posted':'failed',deletionId).run();
  return json({ok:true,deleted:true,recorded:true,reportId:deletionId,deletedReportId:relatedId,linkedPaymentsDeleted:related.length,bankDeltaCents:-oldBank,discordPosted:sent},200,origin);
}
async function mo2State(env,origin){
  const [sum,oldS,stats,history]=await Promise.all([
    env.DB.prepare('SELECT sku,COALESCE(SUM(delta),0) AS qty FROM mo_stock_moves GROUP BY sku').all(),
    env.DB.prepare("SELECT product,COALESCE(SUM(movement),0) AS qty FROM reports WHERE type IN ('production','withdrawal') GROUP BY product").all(),
    env.DB.prepare(`SELECT COALESCE(SUM(bank_delta_cents),0) AS balance,
      COALESCE(SUM(CASE WHEN bank_delta_cents>0 THEN bank_delta_cents ELSE 0 END),0) AS income,
      COALESCE(SUM(CASE WHEN bank_delta_cents<0 THEN -bank_delta_cents ELSE 0 END),0) AS spent,
      COALESCE(SUM(CASE WHEN (kind IN ('supplies','production') OR (kind='molly_buy' AND action<>'sale')) AND payment_status IN ('pending','unpaid') THEN amount_cents ELSE 0 END),0) AS owed,
      COALESCE(SUM(CASE WHEN ((kind='withdrawal' AND action='sell') OR (kind='molly_buy' AND action='sale')) AND payment_status IN ('pending','unpaid') THEN amount_cents ELSE 0 END),0) AS receivable
      FROM mo_events`).first(),
    env.DB.prepare('SELECT id,kind,product,actor,action,quantity,amount_cents,bank_delta_cents,payment_status,related_id,details_json,discord_status,created_at FROM mo_events ORDER BY created_at DESC,id DESC LIMIT 200').all()
  ]);
  const stock={};for(const row of sum.results||[])stock[row.sku]=Number(row.qty)||0;
  for(const row of oldS.results||[]){const sku='product:'+row.product;stock[sku]=(stock[sku]||0)+(Number(row.qty)||0);}
  const entries=(history.results||[]).map(r=>({id:r.id,kind:r.kind,product:r.product,actor:r.actor,action:r.action,quantity:r.quantity,amountCents:r.amount_cents,bankDeltaCents:r.bank_delta_cents,paymentStatus:r.payment_status,relatedId:r.related_id,details:JSON.parse(r.details_json||'{}'),discordPosted:r.discord_status==='posted',createdAt:r.created_at}));
  const legacy=await env.DB.prepare('SELECT id,type,product,actor,action,quantity,movement,total_cents,payment_status,related_id,created_at FROM reports ORDER BY created_at DESC LIMIT 50').all();
  const dRows=await env.DB.prepare('SELECT id,actor,collected_at,due_at,reminded_at,discord_status FROM mo_d_collections ORDER BY collected_at DESC,id DESC LIMIT 50').all();
  const collections=(dRows.results||[]).map(x=>({id:x.id,actor:x.actor,collectedAt:x.collected_at,dueAt:x.due_at,remindedAt:x.reminded_at,discordPosted:x.discord_status==='posted'}));
  for(const x of collections)entries.push({id:x.id,kind:'d_collection',product:'',actor:x.actor,action:'collected',quantity:0,amountCents:0,bankDeltaCents:0,paymentStatus:'na',relatedId:null,details:{dueAt:x.dueAt,remindedAt:x.remindedAt},discordPosted:x.discordPosted,createdAt:x.collectedAt});
  entries.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))||String(b.id).localeCompare(String(a.id)));
  return json({ok:true,version:5,dCollection:collections[0]||null,dCollections:collections,stock,bank:{balanceCents:Number(stats?.balance)||0,inCents:Number(stats?.income)||0,outCents:Number(stats?.spent)||0,owedCents:Number(stats?.owed)||0,receivableCents:Number(stats?.receivable)||0},events:entries,legacy:legacy.results||[],settings:{methWagePerBatchCents:10000,mollyWagePerBatchCents:10000,cokeWagePerRunCents:50000,mollySalePerPillCents:10000}},200,origin);
}


/* Midnight Order D-collection reminders — public self-reported collection, Cloudflare Cron delivery.
   A collection immediately alerts Discord and sets the next due time to 5 hours later.
   A scheduled trigger checks each minute and posts ONE due reminder for the latest collection.
   Collection history is kept in the independent mo_d_collections table. */
const MO3_D_PERIOD_MS=5*60*60*1000;
async function mo3CollectD(env,body,origin){
  const id=mo2NewId(body.id),collector=name(body.actor),notes=mo2Text(body.notes,300,'Collection notes');
  const old=await env.DB.prepare('SELECT id,discord_status,due_at FROM mo_d_collections WHERE id=?').bind(id).first();
  if(old)return json({ok:true,alreadyProcessed:true,recorded:true,reportId:id,discordPosted:old.discord_status==='posted',nextDueAt:old.due_at},200,origin);
  const collectedAt=new Date().toISOString(),dueAt=new Date(Date.now()+MO3_D_PERIOD_MS).toISOString();
  try{
    await env.DB.prepare('INSERT INTO mo_d_collections(id,actor,collected_at,due_at,notes) VALUES(?,?,?,?,?)').bind(id,collector,collectedAt,dueAt,notes).run();
  }catch(e){
    const match=await env.DB.prepare('SELECT id,discord_status,due_at FROM mo_d_collections WHERE id=?').bind(id).first();
    if(match)return json({ok:true,alreadyProcessed:true,recorded:true,reportId:id,discordPosted:match.discord_status==='posted',nextDueAt:match.due_at},200,origin);
    throw e;
  }
  const embed=baseEmbed('📦 MIDNIGHT ORDER • D COLLECTED',0x9460B3,[
    F('Collected by',md(collector),true),F('Collected at (UTC)',collectedAt,true),
    F('Next collection DUE (UTC)',dueAt,true),F('Reference',id,true),
    ...(notes?[F('Notes',md(notes))]:[])
  ],'✅ D has been collected from the RP server. It fills again in **5 hours**. A further reminder will be posted in this Discord channel when the timer is due.');
  const sent=await postDiscord(env,embed);
  await env.DB.prepare('UPDATE mo_d_collections SET discord_status=? WHERE id=?').bind(sent?'posted':'failed',id).run();
  return json({ok:true,recorded:true,reportId:id,discordPosted:sent,nextDueAt:dueAt},200,origin);
}
async function mo3SendDueReminders(env){
  if(!env.DB||!env.DISCORD_WEBHOOK_URL)return;
  const r=await env.DB.prepare('SELECT id,actor,collected_at,due_at,reminded_at FROM mo_d_collections ORDER BY collected_at DESC,id DESC LIMIT 1').first();
  if(!r||r.reminded_at||Date.parse(r.due_at)>Date.now())return;
  const now=new Date().toISOString(),stale=new Date(Date.now()-10*60*1000).toISOString();
  const result=await env.DB.prepare(`UPDATE mo_d_collections SET reminder_claimed_at=?
    WHERE id=? AND reminded_at IS NULL AND due_at<=?
      AND (reminder_claimed_at IS NULL OR reminder_claimed_at<?)
      AND id=(SELECT id FROM mo_d_collections ORDER BY collected_at DESC,id DESC LIMIT 1)`)
    .bind(now,r.id,now,stale).run();
  if(!result.meta?.changes)return;
  try{
    const latest=await env.DB.prepare('SELECT id FROM mo_d_collections ORDER BY collected_at DESC,id DESC LIMIT 1').first();
    if(latest?.id!==r.id)return; // Someone already collected again; the old reminder is obsolete.
    const embed=baseEmbed('⏰ MIDNIGHT ORDER • D COLLECTION DUE',0xE0A95D,[
      F('Last collected by',md(r.actor),true),F('Last collection (UTC)',r.collected_at,true),
      F('Collection deadline (UTC)',r.due_at,true),F('Original collection',r.id,true)
    ],'⚠️ **5 HOURS HAVE PASSED — COLLECT D NOW.** The RP server is due for collection. Once collected, press **D Collected** on the Midnight Order website to restart the 5-hour timer.');
    const sent=await postDiscord(env,embed);
    if(sent)await env.DB.prepare('UPDATE mo_d_collections SET reminded_at=?,reminder_claimed_at=NULL WHERE id=?').bind(new Date().toISOString(),r.id).run();
    else await env.DB.prepare('UPDATE mo_d_collections SET reminder_claimed_at=NULL WHERE id=?').bind(r.id).run();
  }catch(e){
    await env.DB.prepare('UPDATE mo_d_collections SET reminder_claimed_at=NULL WHERE id=?').bind(r.id).run();
    throw e;
  }
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);const path=url.pathname.replace(/\/+$/g,"")||"/";
    const origin=request.headers.get("Origin")||"";
    const allowed=String(env.ALLOWED_ORIGIN||"").replace(/\/+$/g,"");
    if(path==="/api/health" && request.method==="GET" && !origin){return json({ok:true,database:!!env.DB,discord:!!env.DISCORD_WEBHOOK_URL,originConfigured:!!allowed});}
    if(!allowed||origin!==allowed)return json({ok:false,error:"Origin is not allowed. Configure ALLOWED_ORIGIN to the GitHub Pages website's origin."},403);
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders(origin)});
    const routes={"/api/health":"GET","/api/state":"GET","/api/production":"POST","/api/withdrawal":"POST","/api/payment":"POST",
      "/api/v2/state":"GET","/api/v2/production":"POST","/api/v2/supplies":"POST","/api/v2/molly-buy":"POST","/api/v2/withdrawal":"POST","/api/v2/payment":"POST","/api/v2/bank":"POST","/api/v2/stock":"POST","/api/v2/d-collect":"POST","/api/v2/delete":"POST"};
    if(!routes[path])return json({ok:false,error:"Route not found"},404,origin);
    if(request.method!==routes[path])return json({ok:false,error:"Method not allowed"},405,origin);
    if(path==="/api/health")return json({ok:true,database:!!env.DB,discord:!!env.DISCORD_WEBHOOK_URL},200,origin);
    if(!env.DB)return json({ok:false,error:"D1 database not connected. Add binding DB and run schema.sql."},503,origin);
    try{
      if(path==="/api/state")return await state(env,origin);
      if(path==="/api/v2/state")return await mo2State(env,origin);
      if(!env.DISCORD_WEBHOOK_URL)return json({ok:false,error:"Set DISCORD_WEBHOOK_URL in the Worker secrets first."},503,origin);
      const body=await parseBody(request);
      if(path==="/api/v2/production")return await mo2Production(env,body,origin);
      if(path==="/api/v2/supplies")return await mo2Supplies(env,body,origin);
      if(path==="/api/v2/molly-buy")return await mo2MollyBuy(env,body,origin);
      if(path==="/api/v2/withdrawal")return await mo2Withdrawal(env,body,origin);
      if(path==="/api/v2/payment")return await mo2Payment(env,body,origin);
      if(path==="/api/v2/bank")return await mo2Bank(env,body,origin);
      if(path==="/api/v2/stock")return await mo2Stock(env,body,origin);
      if(path==="/api/v2/d-collect")return await mo3CollectD(env,body,origin);
      if(path==="/api/v2/delete")return await mo4DeleteReport(env,body,origin);
      if(path==="/api/production")return await handleProduction(env,body,origin);
      if(path==="/api/withdrawal")return await handleWithdrawal(env,body,origin);
      if(path==="/api/payment")return await handlePayment(env,body,origin);
      return json({ok:false,error:"Unknown route"},404,origin);
    }catch(error){
      const message=String(error.message||error);
      if(/no such table|D1_ERROR|SQLITE_ERROR/i.test(message))return json({ok:false,error:"Database setup incomplete. Run worker/schema.sql in Cloudflare D1."},503,origin);
      return json({ok:false,error:message.slice(0,210)},error.status||422,origin);
    }
  },
  async scheduled(controller,env,ctx){
    const task=mo3SendDueReminders(env);
    if(ctx?.waitUntil)ctx.waitUntil(task);
    await task;
  }
};
