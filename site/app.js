"use strict";

/* Midnight Order RP: standalone web client. Reuses the Icy Rose approach of
   public GitHub Pages + a small Cloudflare Worker + D1 + private Discord webhook.
   There is deliberately no password or verified identity. */
const CFG = window.MIDNIGHT_CONFIG || {};
const APP = document.getElementById("app");
const NAME_INPUT = document.getElementById("rp-name");
const STATUS = document.getElementById("connection-status");
const LABELS = {dashboard:"Overview",meth:"Meth production",weed:"Weed production",molly:"Molly production",withdrawal:"Stock taken out",payment:"Confirm payment",activity:"Report history"};
const PRODUCT_LABELS = {meth:"Meth",weed:"Weed",molly:"Molly"};
const STORAGE = "midnight-order-rp-v1";
let persisted = {};
try { persisted = JSON.parse(localStorage.getItem(STORAGE) || "{}"); } catch {}
const S = {
  view:"dashboard",
  name: typeof persisted.name==="string" ? persisted.name : "",
  templates: persisted.templates && typeof persisted.templates==="object" ? persisted.templates : {},
  pending: persisted.pending && typeof persisted.pending==="object" ? persisted.pending : {},
  connected: false,
  state: { totals:{meth:0,weed:0,molly:0}, reports:[], pending:0 },
  currentPaymentRef:"",
  filter:"all",
  busy:false
};
const $ = (id) => document.getElementById(id);
const escapeHTML = v => String(v ?? "").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
const money = n => (CFG.currency || "$") + Number(n || 0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const count = n => Number(n || 0).toLocaleString("en-US",{maximumFractionDigits:0});
const amount = n => Number(n||0).toLocaleString("en-US",{maximumFractionDigits:2});
const int = n => Number.isFinite(Number(n)) ? Number(n) : 0;
const baseUrl = String(CFG.workerUrl || "").replace(/\/+$/g,"").trim();
const currencyCents = value => Math.round((value + Number.EPSILON)*100);
function saveLocal(){try{localStorage.setItem(STORAGE,JSON.stringify({name:S.name,templates:S.templates,pending:S.pending}));}catch{}}
let toastHandle;
function toast(message,type=""){
  const el=$("toast");el.textContent=message;el.className=`toast show ${type}`;
  clearTimeout(toastHandle);toastHandle=setTimeout(()=>el.classList.remove("show"),6200);
}
function safeName(){const name=NAME_INPUT.value.trim();if(name.length<2){NAME_INPUT.focus();toast("Enter your RP name at the top before posting.","error");return null;}return name;}
function makeRef(prefix="MO"){
  const date=new Date().toISOString().slice(0,10).replace(/-/g,"");
  const bytes=new Uint8Array(6);crypto.getRandomValues(bytes);
  const part=Array.from(bytes,b=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b%32]).join("");
  return `${prefix}-${date}-${part}`;
}
function refFor(key,prefix="MO"){if(!S.pending[key]){S.pending[key]=makeRef(prefix);saveLocal();}return S.pending[key];}
function clearRef(key){delete S.pending[key];saveLocal();}
function identityNote(){return `<div class="form-hint">This report posts as <strong class="identity-name">${escapeHTML(S.name.trim() || "the name you type at the top")}</strong>. The name is self-reported; no password or verification is used.</div>`;}
function offlineNotice(){return S.connected?"":`<div class="notice warning"><strong>Discord reporting isn't connected yet.</strong> You can try the calculators now, but live posting and shared report history need the Cloudflare Worker URL in <span class="mono">site/config.js</span>.</div>`;}
function title(title,subtitle,eyebrow="MIDNIGHT ORDER / REPORTING"){
  return `<div class="page-heading"><div><div class="eyebrow">${escapeHTML(eyebrow)}</div><h1>${escapeHTML(title)}</h1><p class="subtitle">${escapeHTML(subtitle)}</p></div></div>`;
}
function pill(status){const value=String(status||"n/a");return `<span class="status-pill ${value.replace(/[^a-z]/g,"")}">${escapeHTML(({pending:"Pending",unpaid:"Not paid",paid:"Paid",na:"N/A"})[value] || value)}</span>`;}
function formatDate(value){try{return new Date(value).toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});}catch{return value||"";}}
function labelReport(r){
  if(r.type==="production")return `${PRODUCT_LABELS[r.product]||r.product} production`;
  if(r.type==="withdrawal")return `${PRODUCT_LABELS[r.product]||r.product} — ${r.action==="sell"?"taken to sell":"taken to use"}`;
  return `Payment confirmation`;
}
function reportRow(r){
  const main=r.type==="payment"?`${escapeHTML(r.actor)} · ${r.relatedId?"For "+escapeHTML(r.relatedId):"Payment update"}`:`${escapeHTML(r.actor)} · ${count(r.quantity)} ${escapeHTML(r.product)} units`;
  return `<div class="report-row"><div><strong>${escapeHTML(labelReport(r))}</strong><small>${main} · ${formatDate(r.createdAt)}</small></div><div class="report-trailing">${pill(r.paymentStatus)}<button type="button" class="small-link mini-ref" data-copy="${escapeHTML(r.id)}" title="Copy report reference">${escapeHTML(r.id)} ⧉</button></div></div>`;
}
function open(view){
  if(!(view in LABELS))view="dashboard";
  S.view=view;
  document.querySelectorAll(".nav-item[data-view]").forEach(b=>b.classList.toggle("selected",b.dataset.view===view));
  $("breadcrumb-name").textContent=LABELS[view].toUpperCase();
  document.title=`${LABELS[view]} | Midnight Order`;
  closeMenu();
  if(view==="dashboard")renderDashboard();
  else if(view==="meth"||view==="weed"||view==="molly")renderProduction(view);
  else if(view==="withdrawal")renderWithdrawal();
  else if(view==="payment")renderPayment();
  else if(view==="activity")renderActivity();
  window.scrollTo({top:0,behavior:"smooth"});
}
function renderDashboard(){
  const t=S.state.totals || {},rows=(S.state.reports||[]).slice(0,5);
  APP.innerHTML=`
    <section class="hero"><div class="hero-copy"><div class="hero-overline">THE FAMILY / OPERATIONS DESK</div><h2>THE NIGHT<br><span>KEEPS RECORD.</span></h2><p>One place for production costs, product taken out, and payment confirmations. Each submission is recorded and sent to the Discord reporting channel.</p><button class="button" type="button" data-go="withdrawal">Create a stock report <span>↗</span></button></div><img class="hero-logo" src="assets/midnight-order-logo.webp" alt="Midnight Order logo" /></section>
    <div class="kpis">
      <div class="kpi"><div class="kpi-top"><span>METH REPORTED STOCK</span><span class="kpi-icon">◧</span></div><strong>${count(t.meth)}</strong><small>Production recorded to date</small></div>
      <div class="kpi"><div class="kpi-top"><span>WEED REPORTED STOCK</span><span class="kpi-icon">❖</span></div><strong>${count(t.weed)}</strong><small>Produced minus taken out</small></div>
      <div class="kpi"><div class="kpi-top"><span>MOLLY REPORTED STOCK</span><span class="kpi-icon">◇</span></div><strong>${count(t.molly)}</strong><small>Produced minus taken out</small></div>
      <div class="kpi"><div class="kpi-top"><span>UNSETTLED SALES</span><span class="kpi-icon">◷</span></div><strong>${count(S.state.pending)}</strong><small>Marked pending or not paid</small></div>
    </div>
    ${offlineNotice()}
    <div class="section-key">QUICK ACTIONS</div>
    <div class="quick-grid">
      <button class="card quick-card" type="button" data-go="meth"><span class="quick-symbol">◧</span><span class="quick-title">Meth</span><p>Five ingredients, spending and batch cost calculator.</p><span class="quick-link">LOG PRODUCTION →</span></button>
      <button class="card quick-card" type="button" data-go="weed"><span class="quick-symbol">❖</span><span class="quick-title">Weed</span><p>Water, fertilizer and total cost of each batch.</p><span class="quick-link">LOG PRODUCTION →</span></button>
      <button class="card quick-card" type="button" data-go="molly"><span class="quick-symbol">◇</span><span class="quick-title">Molly</span><p>Three ingredients and cost per item produced.</p><span class="quick-link">LOG PRODUCTION →</span></button>
    </div>
    <div class="section-key">RECORDS & PAYMENTS</div>
    <div class="grid-two">
      <section class="card card-pad"><h3 class="panel-title">Recent reports</h3><p class="panel-desc">Latest activity from the shared operations log.</p><div class="report-list">${rows.length?rows.map(reportRow).join(""):`<div class="empty">${S.connected?"No reports yet — make the first entry.":"Reports will appear here once Discord reporting is connected."}</div>`}</div><button type="button" data-go="activity" class="button button-quiet" style="margin-top:18px">View all reports →</button></section>
      <section class="card card-pad"><h3 class="panel-title">Keep the books straight.</h3><p class="panel-desc">Product going out needs a clear record of who took it, why, and whether the sale was paid.</p><div class="subtle-box"><strong>1. Log a withdrawal</strong><br>Choose Weed or Molly, selling or use, and the quantity taken.<br><br><strong>2. Record payment status</strong><br>Mark paid, not paid, or pending when taking it out.<br><br><strong>3. Confirm it later</strong><br>Use the reference number to send a separate payment confirmation to Discord.</div><div class="form-actions" style="margin-top:19px"><button type="button" class="button button-outline" data-go="withdrawal">Stock taken out ↗</button><button type="button" class="button button-quiet" data-go="payment">Confirm payment ✓</button></div></section>
    </div><p class="form-hint" style="margin-top:20px">Stock totals cover <strong>reports submitted through this website only</strong>. Enter any existing stock through production reports if you want those quantities reflected. Negative stock means more has been taken out than reported produced.</p>`;
}
function defaultsFor(product){
  const shared=CFG.recipes?.[product]?.ingredients || [];
  const local=S.templates?.[product];
  if(!Array.isArray(local)||local.length!==shared.length)return shared;
  return shared.map((ing,i)=>({...ing,...local[i]}));
}
function prodIngredientRow(ingredient,i){return `<tr>
  <td><input class="form-input ingredient-name" aria-label="Ingredient ${i+1} name" maxlength="55" value="${escapeHTML(ingredient.name)}" /></td>
  <td><input class="form-input ingredient-qty" aria-label="Amount used for ingredient ${i+1}" type="number" step="any" min="0" max="1000000" value="0" /></td>
  <td><input class="form-input ingredient-cost" aria-label="Cost per unit of ingredient ${i+1}" type="number" step="0.01" min="0" max="1000000000" value="${Number(ingredient.cost||0)}" /></td>
  <td class="line-total">${money(0)}</td>
</tr>`;}
function renderProduction(product){
  const meta=CFG.recipes?.[product],list=defaultsFor(product);
  if(!meta||!list.length){APP.innerHTML="<div class='notice warning'>Recipe configuration is missing.</div>";return;}
  APP.innerHTML=title(`${meta.title} production`,`Record what went into this batch, how much in-game money was spent, and how many items were made. Each submission adds to the shared reported stock.`,`PRODUCTION / ${meta.title.toUpperCase()}`)+offlineNotice()+`
    <div class="form-layout">
      <section class="card card-pad">
        <h2 class="panel-title">Batch ingredients</h2><p class="panel-desc">${escapeHTML(meta.description)}. Edit the ingredient names, quantities and unit costs whenever you need.</p>
        <div class="ingredients-wrap"><table class="ingredient-table"><thead><tr><th style="width:39%">INGREDIENT</th><th style="width:22%">AMOUNT USED</th><th style="width:23%">COST / UNIT</th><th style="width:16%">TOTAL</th></tr></thead><tbody id="ingredient-rows">${list.map(prodIngredientRow).join("")}</tbody></table></div>
        <div class="form-actions" style="margin-top:17px"><button type="button" id="save-ingredient-defaults" class="button button-quiet">Save names & costs on this device</button><button type="button" id="reset-ingredient-defaults" class="button button-quiet">Use shared defaults</button></div>
        <p class="form-hint">Shared starter ingredient names and costs are set in <strong>site/config.js</strong>. Changes on this screen affect this report only unless saved as local defaults.</p>
        <div class="sep"></div>
        <div class="form-grid"><div class="form-group"><label class="form-label" for="made-count">Items made in this batch</label><input class="form-input" id="made-count" type="number" step="1" min="1" max="1000000" placeholder="e.g. 50" /></div><div class="form-group"><label class="form-label" for="batch-label">Batch / reference (optional)</label><input class="form-input" id="batch-label" maxlength="65" placeholder="e.g. Evening batch" /></div></div>
        <div class="form-group" style="margin-top:18px"><label class="form-label" for="batch-notes">Extra notes (optional)</label><textarea class="form-textarea" id="batch-notes" maxlength="400" placeholder="Anything the group should know about this batch…"></textarea></div>
      </section>
      <aside class="card summary-card"><div class="summary-header"><span>BATCH SUMMARY</span><strong>${escapeHTML(meta.title)} / Production</strong></div><div class="summary-content">
        <div class="summary-line"><span>Ingredient lines</span><strong>${list.length}</strong></div>
        <div class="summary-line"><span>Items made</span><strong id="summary-made">0</strong></div>
        <div class="summary-line"><span>Cost per item</span><strong id="summary-unit-cost">${money(0)}</strong></div>
        <div class="summary-total"><span>TOTAL AMOUNT SPENT</span><strong id="summary-total-cost">${money(0)}</strong></div>
        <p class="summary-note">All figures are in-game roleplay values. Discord receives a full ingredient breakdown and the reporter's name.</p>
        <div class="submit-area"><button type="button" id="submit-production" class="button full">✦ Post production report to Discord</button>${identityNote()}</div>
      </div></aside>
    </div>`;
  document.querySelectorAll("#ingredient-rows input").forEach(i=>i.addEventListener("input",updateProductionPreview));
  $("made-count").addEventListener("input",updateProductionPreview);
  $("save-ingredient-defaults").addEventListener("click",()=>{
    S.templates[product]=[...document.querySelectorAll("#ingredient-rows tr")].map(tr=>({name:tr.querySelector(".ingredient-name").value.trim(),cost:Number(tr.querySelector(".ingredient-cost").value||0)}));
    saveLocal();toast("Ingredient names and costs saved on this browser.","success");
  });
  $("reset-ingredient-defaults").addEventListener("click",()=>{delete S.templates[product];saveLocal();renderProduction(product);toast("Shared ingredient defaults restored.");});
  $("submit-production").addEventListener("click",()=>submitProduction(product));
  updateProductionPreview();
}
function getProductionDraft(product){
  const ingredients=[...document.querySelectorAll("#ingredient-rows tr")].map(tr=>({
    name:tr.querySelector(".ingredient-name").value.trim(),
    quantity:Number(tr.querySelector(".ingredient-qty").value||0),
    unitCost:Number(tr.querySelector(".ingredient-cost").value||0)
  }));
  const made=Number($("made-count").value||0);
  const totalCents=ingredients.reduce((sum,l)=>sum+currencyCents(l.quantity*l.unitCost),0);
  return {product,ingredients,made,batchLabel:$("batch-label").value.trim(),notes:$("batch-notes").value.trim(),totalCents};
}
function updateProductionPreview(){
  const trs=[...document.querySelectorAll("#ingredient-rows tr")];
  let cents=0;
  for(const tr of trs){const qty=Number(tr.querySelector(".ingredient-qty").value||0),cost=Number(tr.querySelector(".ingredient-cost").value||0);const subtotal=Number.isFinite(qty*cost)?Math.max(0,currencyCents(qty*cost)):0;cents+=subtotal;tr.querySelector(".line-total").textContent=money(subtotal/100);}
  const made=Math.max(0,Number($("made-count")?.value||0));
  $("summary-made").textContent=count(made);
  $("summary-total-cost").textContent=money(cents/100);
  $("summary-unit-cost").textContent=made>0?money((cents/100)/made):"—";
}
function checkProduction(p){
  if(!Number.isInteger(p.made)||p.made<1||p.made>1000000)throw Error("Enter a valid number of items made (at least 1).");
  const required=CFG.recipes?.[p.product]?.ingredients?.length||0;
  if(p.ingredients.length!==required)throw Error("The recipe ingredient list does not match its configuration.");
  let positive=false;
  for(const item of p.ingredients){
    if(!item.name||item.name.length>55)throw Error("Every ingredient needs a name (55 characters maximum).");
    if(!Number.isFinite(item.quantity)||item.quantity<0||item.quantity>1000000)throw Error("Ingredient amounts must be zero or more.");
    if(!Number.isFinite(item.unitCost)||item.unitCost<0||item.unitCost>1000000000)throw Error("Ingredient unit costs must be zero or more.");
    if(item.quantity>0)positive=true;
  }
  if(!positive)throw Error("Enter the amount used for at least one ingredient.");
  if(!Number.isSafeInteger(p.totalCents)||p.totalCents>100000000000000)throw Error("The calculated total is too large.");
}
async function send(path,payload,key){
  if(S.busy)return;
  if(!S.connected){toast("Connect the Cloudflare Worker before posting to Discord.","error");return;}
  const actor=safeName();if(!actor)return;
  S.busy=true;
  const buttons=[...document.querySelectorAll(".submit-area .button")];
  buttons.forEach(b=>{b.disabled=true;});
  try{
    const result=await request(path,{method:"POST",body:JSON.stringify({...payload,actor,id:refFor(key,path==="/api/payment"?"PC":"MO")})});
    clearRef(key);
    if(result.recorded){toast(result.discordPosted?"Report saved and sent to Discord. ✓":"Report saved, but Discord delivery failed. Check the webhook settings.",result.discordPosted?"success":"error");}
    else toast("Report submitted.","success");
    try{await refreshState();}catch(e){console.warn(e);}
    if(path==="/api/production")renderProduction(payload.product);
    else if(path==="/api/withdrawal")renderWithdrawal();
    else if(path==="/api/payment"){S.currentPaymentRef="";renderPayment();}
  }catch(e){toast(`Not confirmed: ${e.message}. Check report history before retrying.`,"error");}
  finally{S.busy=false;buttons.forEach(b=>{b.disabled=false;});}
}
async function submitProduction(product){
  const draft=getProductionDraft(product);try{checkProduction(draft);}catch(e){toast(e.message,"error");return;}
  const actor=safeName();if(!actor)return;
  if(!confirm(`Post ${PRODUCT_LABELS[product]} production to Discord?\n\nReported by: ${actor}\nMade: ${count(draft.made)}\nSpent: ${money(draft.totalCents/100)}\nCost each: ${money(draft.totalCents/100/draft.made)}\n\nThis will increase reported ${PRODUCT_LABELS[product]} stock.`))return;
  await send("/api/production",{product,made:draft.made,ingredients:draft.ingredients,batchLabel:draft.batchLabel,notes:draft.notes,clientTotal:draft.totalCents/100},`prod-${product}`);
}
function renderWithdrawal(){
  APP.innerHTML=title("Stock taken out","Log Weed or Molly taken to sell or for use. Record who took it, the quantity, and whether any money has been paid.","STOCK / MOVEMENT REPORT")+offlineNotice()+`
  <div class="form-layout"><section class="card card-pad">
    <h2 class="panel-title">1. What was taken?</h2><p class="panel-desc">Select the product and what is happening to it.</p>
    <div class="choice-buttons" id="withdraw-product"><button type="button" class="choice-button active" data-product="weed"><span>❖</span><div><strong>Weed</strong><small>Record a stock movement</small></div></button><button type="button" class="choice-button" data-product="molly"><span>◇</span><div><strong>Molly</strong><small>Record a stock movement</small></div></button></div>
    <div class="sep"></div>
    <h2 class="panel-title">2. Why is it leaving?</h2><div class="choice-buttons" id="withdraw-action"><button type="button" class="choice-button active" data-action="sell"><span>↗</span><div><strong>Taking to sell</strong><small>Track money and payment</small></div></button><button type="button" class="choice-button" data-action="use"><span>◉</span><div><strong>For use</strong><small>Usage report, no payment</small></div></button></div>
    <div class="sep"></div>
    <h2 class="panel-title">3. Stock details</h2>
    <div class="form-grid"><div class="form-group"><label class="form-label" for="withdraw-qty">Quantity taken out</label><input class="form-input" type="number" id="withdraw-qty" step="1" min="1" max="1000000" placeholder="e.g. 25" /></div><div class="form-group"><label class="form-label" for="withdraw-destination">Recipient / destination (optional)</label><input class="form-input" id="withdraw-destination" maxlength="75" placeholder="Who or where it's going" /></div></div>
    <div id="sale-section"><div class="form-grid" style="margin-top:18px"><div class="form-group"><label class="form-label" for="withdraw-unit-price">Sale price per item</label><input class="form-input" type="number" id="withdraw-unit-price" min="0" step="0.01" max="1000000000" value="0" /></div><div class="form-group"><label class="form-label">Payment status</label><div class="payment-toggle"><label><input type="radio" name="withdraw-pay" value="pending" checked /> Pending</label><label><input type="radio" name="withdraw-pay" value="paid" /> Paid</label><label><input type="radio" name="withdraw-pay" value="unpaid" /> Not paid</label></div></div></div></div>
    <div class="form-group" style="margin-top:18px"><label class="form-label" for="withdraw-notes">Notes (optional)</label><textarea class="form-textarea" id="withdraw-notes" maxlength="400" placeholder="Sale details, who is responsible, anything to follow up…"></textarea></div>
    <p class="form-hint">A stock withdrawal is recorded immediately. <strong>Sale payment status can be confirmed later</strong> using its reference number.</p>
  </section>
  <aside class="card summary-card"><div class="summary-header"><span>STOCK MOVEMENT</span><strong id="withdraw-summary-title">Weed / Taking to sell</strong></div><div class="summary-content">
    <div class="summary-line"><span>Quantity out</span><strong id="withdraw-summary-qty">0</strong></div><div class="summary-line"><span>Reported stock left</span><strong id="withdraw-summary-left">${count(S.state.totals.weed)}</strong></div><div class="summary-line"><span>Payment</span><strong id="withdraw-summary-payment">Pending</strong></div>
    <div class="summary-total"><span>EXPECTED SALE TOTAL</span><strong id="withdraw-summary-price">${money(0)}</strong></div>
    <p class="summary-note">The amount taken out will be deducted from the shared reported stock. A copy is sent to the group's Discord channel.</p>
    <div class="submit-area"><button type="button" class="button full" id="submit-withdrawal">↗ Post stock report to Discord</button>${identityNote()}</div>
  </div></aside></div>`;
  document.querySelectorAll("#withdraw-product button").forEach(b=>b.addEventListener("click",()=>{
    document.querySelectorAll("#withdraw-product button").forEach(x=>x.classList.toggle("active",x===b));updateWithdrawalPreview();
  }));
  document.querySelectorAll("#withdraw-action button").forEach(b=>b.addEventListener("click",()=>{
    document.querySelectorAll("#withdraw-action button").forEach(x=>x.classList.toggle("active",x===b));updateWithdrawalPreview();
  }));
  for(const inp of [$("withdraw-qty"),$("withdraw-unit-price"),...document.querySelectorAll('input[name="withdraw-pay"]')])inp.addEventListener("input",updateWithdrawalPreview);
  $("submit-withdrawal").addEventListener("click",submitWithdrawal);
  updateWithdrawalPreview();
}
function getWithdrawalDraft(){
  const product=document.querySelector("#withdraw-product .active")?.dataset.product || "weed";
  const action=document.querySelector("#withdraw-action .active")?.dataset.action || "sell";
  const qty=Number($("withdraw-qty").value||0),unitPrice=Number($("withdraw-unit-price").value||0);
  const paymentStatus=action==="sell"?(document.querySelector('input[name="withdraw-pay"]:checked')?.value||"pending"):"na";
  return {product,action,quantity:qty,unitPrice:action==="sell"?unitPrice:0,paymentStatus,destination:$("withdraw-destination").value.trim(),notes:$("withdraw-notes").value.trim()};
}
function updateWithdrawalPreview(){
  const p=getWithdrawalDraft();
  $("sale-section").hidden=p.action!=="sell";
  $("withdraw-summary-title").textContent=`${PRODUCT_LABELS[p.product]} / ${p.action==="sell"?"Taking to sell":"For use"}`;
  $("withdraw-summary-qty").textContent=count(p.quantity);
  $("withdraw-summary-left").textContent=count((S.state.totals?.[p.product]||0)-Math.max(0,p.quantity));
  $("withdraw-summary-payment").textContent=p.paymentStatus==="na"?"N/A":p.paymentStatus==="unpaid"?"Not paid":p.paymentStatus.charAt(0).toUpperCase()+p.paymentStatus.slice(1);
  $("withdraw-summary-price").textContent=p.action==="sell"?money(Math.max(0,p.quantity*p.unitPrice)):"—";
}
async function submitWithdrawal(){
  const d=getWithdrawalDraft();
  if(!Number.isInteger(d.quantity)||d.quantity<1||d.quantity>1000000){toast("Enter the number of items taken out (at least 1).","error");return;}
  if(d.action==="sell"&&(!Number.isFinite(d.unitPrice)||d.unitPrice<0||d.unitPrice>1000000000)){toast("Enter a valid sale price per item.","error");return;}
  const actor=safeName();if(!actor)return;
  const sale=d.action==="sell";
  if(!confirm(`Post stock withdrawal to Discord?\n\n${actor} took ${count(d.quantity)} ${PRODUCT_LABELS[d.product]} items ${sale?"to sell":"for use"}.\n${sale?`Expected amount: ${money(d.quantity*d.unitPrice)}\nPayment: ${d.paymentStatus}`:"No payment required"}\n\nThis will decrease reported stock.`))return;
  await send("/api/withdrawal",d,"withdrawal");
}
function renderPayment(){
  const candidates=(S.state.reports||[]).filter(r=>r.type==="withdrawal"&&r.action==="sell").slice(0,6);
  APP.innerHTML=title("Confirm a payment","Use a stock withdrawal reference to tell Discord whether the money was paid or remains unpaid. Confirmations are self-reported.","ACCOUNTS / PAYMENT CONFIRMATION")+offlineNotice()+`
  <div class="form-layout"><section class="card card-pad">
    <h2 class="panel-title">Confirm a recorded sale</h2><p class="panel-desc">Every stock-out report has a reference (for example, MO-20261211-ABC123). Enter that reference so the payment is linked to the right transaction.</p>
    <div class="form-group"><label class="form-label" for="payment-ref">Original stock report reference</label><input class="form-input mono" id="payment-ref" autocomplete="off" placeholder="MO-YYYYMMDD-XXXXXX" maxlength="40" value="${escapeHTML(S.currentPaymentRef)}" /></div>
    <div class="form-group"><label class="form-label">What is the payment status?</label><div class="payment-toggle"><label><input type="radio" name="payment-status" value="paid" checked /> ✓ Paid</label><label><input type="radio" name="payment-status" value="unpaid" /> ✕ Not paid</label></div></div>
    <div class="form-grid" style="margin-top:18px"><div class="form-group"><label class="form-label" for="payment-amount">Amount paid (optional)</label><input class="form-input" id="payment-amount" type="number" step="0.01" min="0" max="1000000000000" placeholder="e.g. 12500" /></div><div class="form-group"><label class="form-label" for="payment-note">Confirmed for / by (optional)</label><input class="form-input" id="payment-note" maxlength="100" placeholder="e.g. Paid to treasury" /></div></div>
    <div class="form-group" style="margin-top:18px"><label class="form-label" for="payment-notes">Additional notes (optional)</label><textarea class="form-textarea" id="payment-notes" maxlength="400" placeholder="Transfer details, reason it remains unpaid, or follow-up…"></textarea></div>
    <div class="notice" style="margin-top:20px"><strong>No password is required.</strong> Anyone with access to the site can submit or update a payment status under the name they type. A Discord report is not proof that money was actually transferred.</div>
  </section>
  <aside class="card summary-card"><div class="summary-header"><span>PAYMENT RECORD</span><strong>Linked confirmation</strong></div><div class="summary-content"><p class="summary-note">This posts a new Discord message referencing the original stock report, and updates its displayed payment status in the shared history.</p><div class="summary-line"><span>Current selection</span><strong id="payment-preview-status">Paid</strong></div><div class="summary-line"><span>Payment reference</span><strong id="payment-preview-ref">—</strong></div><div class="submit-area"><button type="button" class="button full" id="submit-payment">✓ Post payment confirmation</button>${identityNote()}</div><div class="sep"></div><h3 class="panel-title" style="font-size:14px">Recent sales</h3><div class="report-list">${candidates.length?candidates.map(r=>`<div class="report-row"><div><strong>${escapeHTML(PRODUCT_LABELS[r.product])} · ${count(r.quantity)} out</strong><small>${escapeHTML(r.actor)} ${pill(r.paymentStatus)}</small></div><button class="small-link" type="button" data-fill-ref="${escapeHTML(r.id)}">Use ref ↗</button></div>`).join(""):`<div class="empty">No sales logged yet.</div>`}</div></div></aside>
  </div>`;
  $("payment-ref").addEventListener("input",updatePaymentPreview);
  document.querySelectorAll('input[name="payment-status"]').forEach(i=>i.addEventListener("input",updatePaymentPreview));
  $("submit-payment").addEventListener("click",submitPayment);
  updatePaymentPreview();
}
function updatePaymentPreview(){
  $("payment-preview-status").textContent=document.querySelector('input[name="payment-status"]:checked')?.value==="paid"?"Paid":"Not paid";
  $("payment-preview-ref").textContent=$("payment-ref").value.trim()||"—";
}
async function submitPayment(){
  const ref=$("payment-ref").value.trim().toUpperCase();
  if(!/^MO-\d{8}-[A-Z2-9]{6}$/.test(ref)){toast("Enter a valid stock withdrawal reference beginning with MO-.","error");return;}
  const paymentStatus=document.querySelector('input[name="payment-status"]:checked')?.value||"paid";
  const paidInput=$("payment-amount").value.trim();
  const amountPaid=paidInput===""?null:Number(paidInput);
  if(amountPaid!==null&&(!Number.isFinite(amountPaid)||amountPaid<0||amountPaid>1000000000000)){toast("Enter a valid payment amount.","error");return;}
  const actor=safeName();if(!actor)return;
  if(!confirm(`Post payment confirmation?\n\nReference: ${ref}\nSubmitted by: ${actor}\nStatus: ${paymentStatus==="paid"?"PAID":"NOT PAID"}\n\nThe original sale record will be updated.`))return;
  await send("/api/payment",{reportId:ref,paymentStatus,amountPaid,note:$("payment-note").value.trim(),notes:$("payment-notes").value.trim()},"payment");
}
function renderActivity(){
  const reports=(S.state.reports||[]).filter(r=>S.filter==="all"||r.type===S.filter);
  APP.innerHTML=title("Report history","A shared record of production, stock taken out and payment confirmations. Click any reference to copy it.","REPORTS / SHARED RECORDS")+offlineNotice()+`
    <section class="card card-pad"><div class="history-tools"><div><h2 class="panel-title">Latest reports</h2><p class="panel-desc" style="margin-bottom:0">${S.connected?`Showing the latest ${S.state.reports.length} recorded entries.`:"Connect Cloudflare to load live reports."}</p></div><div class="form-actions"><select class="form-select" id="history-filter" aria-label="Filter report type" style="width:170px"><option value="all" ${S.filter==="all"?"selected":""}>All report types</option><option value="production" ${S.filter==="production"?"selected":""}>Production</option><option value="withdrawal" ${S.filter==="withdrawal"?"selected":""}>Stock taken out</option><option value="payment" ${S.filter==="payment"?"selected":""}>Payments</option></select><button type="button" class="button button-quiet" id="history-refresh">↻ Refresh</button></div></div>
    <div class="history-table-wrap"><table class="history-table"><thead><tr><th>DATE / TIME</th><th>REPORT</th><th>SUBMITTED BY</th><th>QUANTITY / TOTAL</th><th>PAYMENT</th><th>REFERENCE</th></tr></thead><tbody>${reports.length?reports.map(r=>`<tr><td><small>${formatDate(r.createdAt)}</small></td><td><strong>${escapeHTML(labelReport(r))}</strong></td><td>${escapeHTML(r.actor)}</td><td>${r.type==="payment"?(r.amountPaidCents===null?"—":money(r.amountPaidCents/100)):`${count(r.quantity)} units${r.type==="production"?" · "+money(r.totalCents/100):r.action==="sell"?" · "+money(r.totalCents/100):""}`}</td><td>${pill(r.paymentStatus)}${r.type==="withdrawal"&&r.action==="sell"?` <button class="small-link" data-confirm-ref="${escapeHTML(r.id)}" type="button">Confirm</button>`:""}</td><td><button class="small-link ref" type="button" data-copy="${escapeHTML(r.id)}">${escapeHTML(r.id)} ⧉</button></td></tr>`).join(""):`<tr><td colspan="6" class="empty">No matching reports yet.</td></tr>`}</tbody></table></div></section>`;
  $("history-filter").addEventListener("change",e=>{S.filter=e.target.value;renderActivity();});
  $("history-refresh").addEventListener("click",async()=>{try{await refreshState();toast("Report history refreshed.","success");}catch(e){toast(e.message,"error");}renderActivity();});
}
async function request(path,options={}){
  if(!baseUrl)throw Error("Worker URL hasn't been set in site/config.js");
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),19000);
  try{
    const res=await fetch(baseUrl+path,{...options,cache:"no-store",headers:{"Content-Type":"application/json",...(options.headers||{})},signal:controller.signal});
    let body;try{body=await res.json();}catch{body={};}
    if(!res.ok||body.ok===false)throw Error(body.error||`Server returned ${res.status}`);
    return body;
  }catch(e){if(e.name==="AbortError")throw Error("Request timed out");throw e;}finally{clearTimeout(timer);}
}
async function connect(){
  if(!baseUrl){STATUS.classList.add("is-offline");STATUS.querySelector("span:last-child").textContent="Setup needed";return;}
  try{
    const health=await request("/api/health");
    S.connected=health.ok===true&&health.database===true&&health.discord===true;
    STATUS.classList.toggle("is-online",S.connected);STATUS.classList.toggle("is-offline",!S.connected);
    STATUS.querySelector("span:last-child").textContent=S.connected?"DISCORD CONNECTED":"SETUP INCOMPLETE";
  }catch(e){S.connected=false;STATUS.classList.add("is-offline");STATUS.querySelector("span:last-child").textContent="DISCONNECTED";console.warn("Worker connection failed",e);}
}
async function refreshState(){if(!S.connected)return;const response=await request("/api/state");S.state={totals:response.totals||{meth:0,weed:0,molly:0},reports:response.reports||[],pending:response.pending||0};if(["dashboard","activity"].includes(S.view))open(S.view);}
function closeMenu(){const sidebar=$("sidebar");sidebar.classList.remove("open");$("mobile-shade").hidden=true;$("menu-toggle").setAttribute("aria-expanded","false");}
function init(){
  NAME_INPUT.value=S.name;
  NAME_INPUT.addEventListener("input",e=>{S.name=e.target.value.slice(0,50);saveLocal();document.querySelectorAll(".identity-name").forEach(n=>n.textContent=S.name.trim()||"the name you type at the top");});
  document.querySelectorAll(".nav-item[data-view]").forEach(b=>b.addEventListener("click",()=>open(b.dataset.view)));
  APP.addEventListener("click",async e=>{
    const go=e.target.closest("[data-go]");if(go){open(go.dataset.go);return;}
    const fill=e.target.closest("[data-fill-ref]");if(fill){$("payment-ref").value=fill.dataset.fillRef;updatePaymentPreview();toast("Sale reference added to the payment form.");return;}
    const confirmRef=e.target.closest("[data-confirm-ref]");if(confirmRef){S.currentPaymentRef=confirmRef.dataset.confirmRef;open("payment");return;}
    const copy=e.target.closest("[data-copy]");if(copy){try{await navigator.clipboard.writeText(copy.dataset.copy);toast("Report reference copied.","success");}catch{toast("Clipboard permission unavailable.","error");}return;}
  });
  $("menu-toggle").addEventListener("click",()=>{const x=$("sidebar").classList.toggle("open");$("mobile-shade").hidden=!x;$("menu-toggle").setAttribute("aria-expanded",String(x));});
  $("mobile-shade").addEventListener("click",closeMenu);
  open("dashboard");
  void(async()=>{await connect();try{await refreshState();}catch(e){console.warn("Could not load report history",e);}open(S.view);})();
}
init();
