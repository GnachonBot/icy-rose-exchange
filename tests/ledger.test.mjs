import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker/midnight-order-worker.mjs';
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../worker/schema.sql',import.meta.url),'utf8'));
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args;}bind(...args){return new Statement(this.sql,args);}async run(){const result=db.prepare(this.sql).run(...this.args);return {...result,meta:{changes:result.changes}};}async first(){return db.prepare(this.sql).get(...this.args)||null;}async all(){return {results:db.prepare(this.sql).all(...this.args)}}}
const DB={prepare(sql){return new Statement(sql)},async batch(stmts){db.exec('BEGIN');try{const x=[];for(const s of stmts)x.push(await s.run());db.exec('COMMIT');return x;}catch(e){db.exec('ROLLBACK');throw e;}}};
const env={DB,DISCORD_WEBHOOK_URL:'https://discord.local/webhook',ALLOWED_ORIGIN:'https://gnachonbot.github.io'};
const posted=[];const oldFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{if(String(url).includes('discord.local')){posted.push(JSON.parse(options.body));return new Response(null,{status:204})}return oldFetch(url,options)};
const url='https://worker.example',origin='https://gnachonbot.github.io';let counter=0;
const rid=(prefix='MO')=>prefix+'-20261211-'+String(++counter).padStart(6,'A').replace(/0/g,'B').replace(/1/g,'C').replace(/2/g,'D').replace(/3/g,'E').replace(/4/g,'F').replace(/5/g,'G').replace(/6/g,'H').replace(/7/g,'J').replace(/8/g,'K').replace(/9/g,'L').slice(-6);
// Generate stable unique strings allowed by ref pattern.
const id=(k,prefix='MO')=>`${prefix}-20261211-${'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.slice(k,k+6)}`;
async function call(path,body,head=origin){const response=await worker.fetch(new Request(url+path,{method:body?'POST':'GET',headers:{Origin:head,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env);return {status:response.status,body:await response.json()};}
const who='Crew RP';
const ingred=(sku,name,quantity,unitCost)=>({sku,name,quantity,unitCost});
const meth=[ingred('ing:preservative','Preservative',3,40),ingred('ing:bulk_gelatin','Bulk Gelatin',3,36),ingred('ing:caffeine_pills','Caffeine Pills',5,20),ingred('ing:baggie','Baggie',1,30),ingred('ing:vacuum_seal','Vacuum Seal',1,30)];
const s=async()=>{const r=await call('/api/v2/state');assert.equal(r.status,200,JSON.stringify(r.body));return r.body};
test('v2 health and shared empty ledger',async()=>{let r=await s();assert.equal(r.version,5);assert.equal(r.bank.balanceCents,0);assert.equal(r.stock['product:meth']||0,0);});
test('out-of-origin requests rejected',async()=>{assert.equal((await call('/api/v2/state',null,'https://wrong.example')).status,403);});
test('ingredient purchase receipt adds stock but pending cost does not debit bank',async()=>{let r=await call('/api/v2/supplies',{id:id(0),actor:who,items:meth,paymentStatus:'pending',vendor:'Test Vendor',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.discordPosted,true);let x=await s();assert.equal(x.bank.owedCents,38800);assert.equal(x.bank.balanceCents,0);assert.equal(x.stock['ing:preservative'],3);assert.equal(x.events[0].amountCents,38800);assert.match(posted.at(-1).embeds[0].title,/SUPPLIES PURCHASE/);});
test('pay receipt once: bank falls by $388, duplicate ID changes nothing',async()=>{const payload={id:id(7,'PC'),actor:'Treasury RP',reportId:id(0),paymentStatus:'paid',notes:'Reimbursed'};let r=await call('/api/v2/payment',payload);assert.equal(r.status,200,JSON.stringify(r.body));let x=await s();assert.equal(x.bank.balanceCents,-38800);assert.equal(x.bank.owedCents,0);const n=posted.length;r=await call('/api/v2/payment',payload);assert.equal(r.body.alreadyProcessed,true);assert.equal((await s()).bank.balanceCents,-38800);assert.equal(posted.length,n);});
test('Meth batch consumes supplies, makes 12 bags, owes one $100 work payment',async()=>{const r=await call('/api/v2/production',{id:id(1),actor:who,product:'meth',batches:1,made:12,ingredients:meth,batchLabel:'Batch one',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));const x=await s();assert.equal(x.stock['product:meth'],12);assert.equal(x.stock['ing:preservative'],0);assert.equal(x.bank.balanceCents,-38800);assert.equal(x.bank.owedCents,10000);assert.match(posted.at(-1).embeds[0].description,/Work payment owed/);});
test('Meth wages payment decreases bank only on confirmation',async()=>{const r=await call('/api/v2/payment',{id:id(8,'PC'),actor:who,reportId:id(1),paymentStatus:'paid',notes:''});assert.equal(r.status,200);const x=await s();assert.equal(x.bank.balanceCents,-48800);assert.equal(x.bank.owedCents,0);});
test('Coke Run creates finished Coke without consuming powdered milk; Molly uses Coke and Meth',async()=>{let r=await call('/api/v2/production',{id:id(2),actor:who,product:'coke',batches:1,made:2,ingredients:[],notes:'',batchLabel:''});assert.equal(r.status,200,JSON.stringify(r.body));r=await call('/api/v2/production',{id:id(3),actor:who,product:'molly',batches:1,made:10,ingredients:[ingred('product:meth','Meth Bag',1,32.33),ingred('ing:pill_bottle','Pill Bottle',1,8),ingred('product:coke','Coke',1,0)],notes:'',batchLabel:''});assert.equal(r.status,200,JSON.stringify(r.body));const x=await s();assert.equal(x.stock['product:meth'],11);assert.equal(x.stock['product:coke'],1);assert.equal(x.stock['product:molly'],10);assert.equal(x.bank.owedCents,60000);});
test('Molly sale 4 x $100 paid credits bank and deducts four pills',async()=>{const r=await call('/api/v2/molly-buy',{id:id(4),actor:who,quantity:4,source:'Buying Member',paymentStatus:'paid',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));const x=await s();assert.equal(x.bank.balanceCents,-8800);assert.equal(x.stock['product:molly'],6);assert.equal(x.bank.owedCents,60000);assert.match(posted.at(-1).embeds[0].title,/MOLLY SOLD TO MEMBER/);});
test('Molly withdrawn to sell unpaid and paid later: bank only grows on payment',async()=>{let r=await call('/api/v2/withdrawal',{id:id(5),actor:who,product:'molly',quantity:3,action:'sell',unitPrice:150,paymentStatus:'pending',recipient:'Tester',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));let x=await s();assert.equal(x.stock['product:molly'],3);assert.equal(x.bank.receivableCents,45000);assert.equal(x.bank.balanceCents,-8800);r=await call('/api/v2/payment',{id:id(9,'PC'),actor:who,reportId:id(5),paymentStatus:'paid',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));x=await s();assert.equal(x.bank.receivableCents,0);assert.equal(x.bank.balanceCents,36200);});
test('reverse a paid sale confirmation does reverse exactly once',async()=>{const r=await call('/api/v2/payment',{id:id(10,'PC'),actor:who,reportId:id(5),paymentStatus:'unpaid',notes:'Correction'});assert.equal(r.status,200);const x=await s();assert.equal(x.bank.balanceCents,-8800);assert.equal(x.bank.receivableCents,45000);});
test('manual bank opening deposit and stock corrections generate exact ledger entries',async()=>{let r=await call('/api/v2/bank',{id:id(6),actor:who,action:'deposit',amount:25000,reason:'Opening RP bank balance',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));r=await call('/api/v2/stock',{id:id(11),actor:who,sku:'ing:water',delta:50,reason:'Existing water',notes:''});assert.equal(r.status,200,JSON.stringify(r.body));const x=await s();assert.equal(x.bank.balanceCents,2500000-8800);assert.equal(x.stock['ing:water'],50);});
test('invalid Molly rate cannot be sent, stock corrections reject forbidden sku',async()=>{const r=await call('/api/v2/stock',{id:id(12),actor:who,sku:'ing:forbidden',delta:100,reason:'x',notes:''});assert.equal(r.status,422);});
test('reject a Molly batch with output not equal to 10 per batch',async()=>{const r=await call('/api/v2/production',{id:id(13),actor:who,product:'molly',batches:2,made:5,ingredients:[ingred('product:meth','Meth',2,32.33),ingred('ing:pill_bottle','Bottle',2,8),ingred('product:coke','Coke',2,0)],notes:'',batchLabel:''});assert.equal(r.status,422);});

test('Powdered Milk is $15 and Coke run owes exactly $500',async()=>{
  const x=await s();
  const coke=x.events.find(e=>e.id===id(2));
  assert.equal(coke.amountCents,50000);assert.equal(coke.details.totalCents,0);
  assert.equal(x.bank.owedCents,60000);
});
test('Old Molly buy-in form rejected to protect the bank',async()=>{
  const r=await call('/api/v2/molly-buy',{id:id(14),actor:who,quantity:1,paymentStatus:'paid',addStock:false,source:'Old form'});
  assert.equal(r.status,422);assert.match(r.body.error,/Refresh/);
});
test('Unpaid Molly sale is receivable, confirming it adds money exactly once',async()=>{
  let r=await call('/api/v2/molly-buy',{id:id(15),actor:who,quantity:1,source:'Member buying',paymentStatus:'pending',notes:''});
  assert.equal(r.status,200,JSON.stringify(r.body));
  let x=await s();assert.equal(x.stock['product:molly'],2);assert.equal(x.bank.receivableCents,55000);
  const oldBank=x.bank.balanceCents;
  r=await call('/api/v2/payment',{id:id(16,'PC'),actor:who,reportId:id(15),paymentStatus:'paid',notes:''});
  assert.equal(r.status,200,JSON.stringify(r.body));x=await s();
  assert.equal(x.bank.balanceCents,oldBank+10000);assert.equal(x.bank.receivableCents,45000);
  r=await call('/api/v2/payment',{id:id(16,'PC'),actor:who,reportId:id(15),paymentStatus:'paid',notes:''});
  assert.equal(r.body.alreadyProcessed,true);assert.equal((await s()).bank.balanceCents,oldBank+10000);
  r=await call('/api/v2/payment',{id:id(17,'PC'),actor:who,reportId:id(15),paymentStatus:'unpaid',notes:'Corrected payment'});
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await s()).bank.balanceCents,oldBank);
});
test('D collection announces immediately, stored due exactly 5 hours later',async()=>{
  const r=await call('/api/v2/d-collect',{id:id(18),actor:'D Collector RP',notes:'Server emptied'});
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.discordPosted,true);
  const x=await s();assert.equal(x.dCollection.actor,'D Collector RP');assert.equal(x.dCollections.length,1);
  assert.equal(Date.parse(x.dCollection.dueAt)-Date.parse(x.dCollection.collectedAt),18000000);
  assert.match(posted.at(-1).embeds[0].title,/D COLLECTED/);
  assert.ok(x.events.some(e=>e.kind==='d_collection'));
});
test('Cron sends one due reminder and not an early or repeated one',async()=>{
  const before=posted.length;
  await worker.scheduled({cron:'* * * * *'},env,{waitUntil(){}});
  assert.equal(posted.length,before);
  db.prepare('UPDATE mo_d_collections SET due_at=? WHERE id=?').run(new Date(Date.now()-61000).toISOString(),id(18));
  await worker.scheduled({cron:'* * * * *'},env,{waitUntil(){}});
  assert.equal(posted.length,before+1);assert.match(posted.at(-1).embeds[0].title,/D COLLECTION DUE/);
  assert.ok((await s()).dCollection.remindedAt);
  await worker.scheduled({cron:'* * * * *'},env,{waitUntil(){}});
  assert.equal(posted.length,before+1);
});
test('Collecting D again resets the countdown without stale reminder',async()=>{
  const r=await call('/api/v2/d-collect',{id:id(19),actor:'Second Collector',notes:''});assert.equal(r.status,200);
  const x=await s();assert.equal(x.dCollection.id,id(19));assert.equal(x.dCollections.length,2);assert.equal(x.dCollection.remindedAt,null);
  const n=posted.length;await worker.scheduled({cron:'* * * * *'},env,{waitUntil(){}});
  assert.equal(posted.length,n);
});


test('Reject stale Coke production forms with ingredient rows',async()=>{
 const r=await call('/api/v2/production',{id:id(20),actor:'Coke Runner',product:'coke',batches:1,made:4,ingredients:[ingred('ing:powdered_milk','Powdered Milk',2,15),ingred('ing:brick','Brick',2,0)],batchLabel:'Old form',notes:''});
 assert.equal(r.status,422);assert.match(r.body.error,/Refresh/);
});
test('Reject multiple Coke runs in a single report: flat wage is $500 for one run',async()=>{
 const r=await call('/api/v2/production',{id:id(21),actor:'Coke Runner',product:'coke',batches:2,made:4,ingredients:[],batchLabel:'Two runs',notes:''});
 assert.equal(r.status,422);assert.match(r.body.error,/One Coke run/);
});
test('Powdered Milk stays stocked after Coke Run while new Coke stock and $500 wages are recorded',async()=>{
 let r=await call('/api/v2/supplies',{id:id(22),actor:who,items:[ingred('ing:powdered_milk','Powdered Milk',10,15)],paymentStatus:'pending',vendor:'Supplies',notes:''});
 assert.equal(r.status,200,JSON.stringify(r.body));
 let x=await s();const milk=x.stock['ing:powdered_milk'];const coke=x.stock['product:coke'];const beforeOwed=x.bank.owedCents;
 r=await call('/api/v2/production',{id:id(23),actor:who,product:'coke',batches:1,made:3,ingredients:[],batchLabel:'One Coke Run',notes:''});
 assert.equal(r.status,200,JSON.stringify(r.body));x=await s();
 assert.equal(x.stock['ing:powdered_milk'],milk);assert.equal(x.stock['product:coke'],coke+3);
 assert.equal(x.bank.owedCents,beforeOwed+50000);
 assert.match(posted.at(-1).embeds[0].title,/COKE RUN COMPLETED/);
});
test('Set exact bank balance logs difference, Discord receipt and preserves past events',async()=>{
 const x=await s();const before=x.bank.balanceCents;const target=1234567;
 const eventCount=x.events.length;
 const payload={id:id(24),actor:'Treasurer RP',action:'set',amount:12345.67,expectedBalanceCents:before,reason:'Counted actual in-game cash',notes:'Audit correction'};
 let r=await call('/api/v2/bank',payload);assert.equal(r.status,200,JSON.stringify(r.body));
 let y=await s();assert.equal(y.bank.balanceCents,target);
 assert.equal(r.body.bankDeltaCents,target-before);
 assert.equal(y.events.filter(e=>e.kind==='bank'&&e.action==='set').length,1);
 assert.equal(y.events.length,eventCount+1);
 assert.equal(y.events.find(e=>e.id===id(24)).details.previousBalanceCents,before);
 assert.match(posted.at(-1).embeds[0].title,/EXACT BALANCE SET/);
 const n=posted.length;
 r=await call('/api/v2/bank',payload);assert.equal(r.status,200);assert.equal(r.body.alreadyProcessed,true);
 assert.equal((await s()).bank.balanceCents,target);assert.equal(posted.length,n);
});
test('Stale bank set is refused; setting same or zero balance is auditable',async()=>{
 let r=await call('/api/v2/bank',{id:id(25),actor:'Treasurer RP',action:'set',amount:42,expectedBalanceCents:0,reason:'Old page',notes:''});
 assert.equal(r.status,409);assert.equal((await s()).bank.balanceCents,1234567);
 r=await call('/api/v2/bank',{id:id(26),actor:'Treasurer RP',action:'set',amount:0,expectedBalanceCents:1234567,reason:'Balance is now zero',notes:''});
 assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await s()).bank.balanceCents,0);
 r=await call('/api/v2/bank',{id:id(25),actor:'Treasurer RP',action:'set',amount:0,expectedBalanceCents:0,reason:'Verified empty safe',notes:''});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await s()).bank.balanceCents,0);assert.equal((await s()).events.filter(x=>x.kind==='bank'&&x.action==='set').length,3);
});
test('New website labels Buy Molly, hides stock out and displays Coke Run',()=>{
 const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
 const app=readFileSync(new URL('../site/app.js',import.meta.url),'utf8');
 assert.match(html,/Buy Molly \$100/);assert.match(html,/Coke Run/);
 assert.doesNotMatch(html,/data-view="withdrawal"/);
 assert.match(app,/function cokeRunPage/);assert.match(app,/function submitCokeRun/);
 assert.match(app,/name="mb-status" value="paid"/);
 assert.match(app,/name="mb-status" value="unpaid"/);
 assert.doesNotMatch(app,/name="mb-status" value="pending"/);
});

test('Test purchase and linked PAID confirmation can be deleted together, reversing bank and stock',async()=>{
  const before=await s();const postedBefore=posted.length;
  const pid='MO-20261211-TESTAA',payId='PC-20261211-TESTAB',delId='MO-20261211-DELAAA';
  let r=await call('/api/v2/supplies',{id:pid,actor:'Testing RP',items:[ingred('ing:water','Water',10,10)],paymentStatus:'pending',vendor:'Test purchase',notes:''});
  assert.equal(r.status,200,JSON.stringify(r.body));
  r=await call('/api/v2/payment',{id:payId,actor:'Testing RP',reportId:pid,paymentStatus:'paid',notes:'Test paid'});
  assert.equal(r.status,200,JSON.stringify(r.body));
  let x=await s();assert.equal(x.bank.balanceCents,before.bank.balanceCents-10000);
  assert.equal(x.stock['ing:water'],before.stock['ing:water']+10);
  r=await call('/api/v2/delete',{id:delId,actor:'Testing RP',reportId:pid,reason:'Test order complete',confirm:'DELETE'});
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.deleted,true);
  assert.equal(r.body.linkedPaymentsDeleted,1);assert.equal(r.body.bankDeltaCents,10000);
  x=await s();assert.equal(x.bank.balanceCents,before.bank.balanceCents);
  assert.equal(x.stock['ing:water'],before.stock['ing:water']);
  assert.equal(x.events.some(e=>e.id===pid),false);assert.equal(x.events.some(e=>e.id===payId),false);
  const audit=x.events.find(e=>e.id===delId);assert.equal(audit.action,'deleted');
  assert.equal(audit.details.reason,'Test order complete');assert.equal(audit.details.deletedReport.id,pid);
  assert.ok(posted.length>=postedBefore+3);
  assert.match(posted.at(-1).embeds[0].title,/REPORT DELETED/);
  assert.equal(posted.at(-1).embeds[0].description.includes('Test order complete'),true);
  const count=posted.length;
  r=await call('/api/v2/delete',{id:delId,actor:'Testing RP',reportId:pid,reason:'Test order complete',confirm:'DELETE'});
  assert.equal(r.status,200);assert.equal(r.body.alreadyProcessed,true);
  assert.equal(posted.length,count);assert.equal((await s()).bank.balanceCents,before.bank.balanceCents);
});
test('Deleting a payment entry also deletes its original sale and linked confirmations',async()=>{
  const before=await s();
  const sale='MO-20261211-SALEAA',payment='PC-20261211-PAYAAA',del='MO-20261211-DELBBB';
  let r=await call('/api/v2/molly-buy',{id:sale,actor:'Test crew',quantity:2,source:'Test member',paymentStatus:'unpaid',notes:''});
  assert.equal(r.status,200,JSON.stringify(r.body));
  r=await call('/api/v2/payment',{id:payment,actor:'Test crew',reportId:sale,paymentStatus:'paid',notes:''});
  assert.equal(r.status,200,JSON.stringify(r.body));
  r=await call('/api/v2/delete',{id:del,actor:'Test crew',reportId:payment,reason:'Delete test sale',confirm:'DELETE'});
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.deletedReportId,sale);
  const x=await s();assert.equal(x.stock['product:molly'],before.stock['product:molly']);
  assert.equal(x.bank.balanceCents,before.bank.balanceCents);
  assert.equal(x.bank.receivableCents,before.bank.receivableCents);
  assert.equal(x.events.some(e=>e.id===sale||e.id===payment),false);
});
test('Deletion requires the typed confirmation and audit records cannot be deleted',async()=>{
  const bad='MO-20261211-DELCCC';
  let r=await call('/api/v2/delete',{id:bad,actor:'Test crew',reportId:'MO-20261211-DELAAA',reason:'Remove audit',confirm:'DELETE'});
  assert.equal(r.status,409);assert.match(r.body.error,/audit/);
  r=await call('/api/v2/delete',{id:bad,actor:'Test crew',reportId:'MO-20261211-DELBBB',reason:'No approval',confirm:'NO'});
  assert.equal(r.status,422);assert.match(r.body.error,/DELETE/);
  assert.ok((await s()).events.some(e=>e.id==='MO-20261211-DELBBB'));
});
test('Delete a bank test deposit and restore recorded cash while keeping an audit entry',async()=>{
  const old=await s(),bid='MO-20261211-BANKAA',del='MO-20261211-DELDDD';
  let r=await call('/api/v2/bank',{id:bid,actor:'Treasurer RP',action:'deposit',amount:123,reason:'Test bank transfer',notes:''});
  assert.equal(r.status,200);
  assert.equal((await s()).bank.balanceCents,old.bank.balanceCents+12300);
  r=await call('/api/v2/delete',{id:del,actor:'Treasurer RP',reportId:bid,reason:'Test transaction',confirm:'DELETE'});
  assert.equal(r.status,200,JSON.stringify(r.body));const x=await s();
  assert.equal(x.bank.balanceCents,old.bank.balanceCents);assert.equal(x.events.some(e=>e.id===bid),false);
  assert.ok(x.events.some(e=>e.id===del&&e.action==='deleted'));
});
test('Delete a D collection test entry without resurrecting a stale five-hour reminder',async()=>{
  const original=await s();const due=original.dCollection;
  assert.ok(due);const del='MO-20261211-DELDDD'.replace('DELDDD','DELEEE');
  const r=await call('/api/v2/delete',{id:del,actor:'Tester RP',reportId:due.id,reason:'Test D collection',confirm:'DELETE'});
  assert.equal(r.status,200,JSON.stringify(r.body));
  const x=await s();assert.equal(x.dCollections.some(y=>y.id===due.id),false);
  assert.equal(x.dCollection?.id,id(18));
  assert.equal(x.bank.balanceCents,original.bank.balanceCents);
  const count=posted.length;
  await worker.scheduled({cron:'* * * * *'},env,{waitUntil(){}});
  assert.equal(posted.length,count);
});
test('Delete old Midnight Order production from legacy reports and remove its legacy stock',async()=>{
  const pid='MO-20261211-LEGACY',del='MO-20261211-DELFFF';
  const before=await s();
  db.prepare("INSERT INTO reports(id,type,product,actor,action,quantity,movement,total_cents,payment_status,details_json) VALUES(?,?,?,?,?,?,?,?,?,?)")
    .run(pid,'production','meth','Test RP','',4,4,0,'na','{}');
  let x=await s();assert.equal(x.stock['product:meth'],before.stock['product:meth']+4);
  let r=await call('/api/v2/delete',{id:del,actor:'Test RP',reportId:pid,reason:'Old test order',confirm:'DELETE'});
  assert.equal(r.status,200,JSON.stringify(r.body));x=await s();
  assert.equal(x.stock['product:meth'],before.stock['product:meth']);
  assert.ok(x.events.some(e=>e.id===del&&e.action==='deleted'));
  assert.ok(!x.legacy.some(y=>y.id===pid));
});
test('History offers report Delete buttons without enabling deletion of audit records',()=>{
  const app=readFileSync(new URL('../site/app.js',import.meta.url),'utf8');
  assert.match(app,/data-delete-id/);assert.match(app,/function deleteReport/);
  assert.match(app,/action==="deleted"/);assert.match(app,/Delete cancelled/);
  const html=readFileSync(new URL('../site/index.html',import.meta.url),'utf8');
  assert.match(html,/app\.js\?v=report-delete-20261211/);
});
