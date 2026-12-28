'use strict';
(function(){
const $=s=>document.querySelector(s),cfg=window.ASTI_CONFIG;
let token=null,seq=0,busy=false,stock=[],ledger=[],pending=null,ledgerTab='all',preorderFinanceSync='unknown';
const origin='https://vmxpylqftsjyzlavoqfj.supabase.co';
const SESSION_KEY='asti-os-session-v1';
let refreshToken=null,expiresAt=0,renewing=null,sessionSaved=false;
function storedSession(){
 try{const x=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null');return x&&typeof x.access_token==='string'&&x.access_token&&typeof x.refresh_token==='string'&&x.refresh_token&&Number.isFinite(x.expires_at)?x:null}catch{return null}
}
function forgetSession(){sessionSaved=false;try{sessionStorage.removeItem(SESSION_KEY)}catch{}}
function saveSession(s){
 if(typeof s?.access_token!=='string'||!s.access_token)throw Error('session');
 token=s.access_token;refreshToken=typeof s.refresh_token==='string'&&s.refresh_token?s.refresh_token:null;
 expiresAt=Number(s.expires_at)|| (Number(s.expires_in)>0?Math.floor(Date.now()/1000)+Number(s.expires_in):0);
 if(refreshToken&&expiresAt>0){try{sessionStorage.setItem(SESSION_KEY,JSON.stringify({access_token:token,refresh_token:refreshToken,expires_at:expiresAt}));sessionSaved=Boolean(storedSession())}catch{sessionSaved=false}}
 else forgetSession();
}
async function ensureSession(){
 if(!refreshToken||expiresAt>Date.now()/1000+60)return;
 if(renewing)return renewing;
 const ticket=seq,rt=refreshToken;
 const task=(async()=>{
  const res=await request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:rt},null);
  const s=await res.json();
  if(ticket!==seq||refreshToken!==rt)throw Error('session_changed');
  if(typeof s?.refresh_token!=='string'||!s.refresh_token)throw Error('session');
  saveSession(s);
 })();
 renewing=task;
 try{await task}finally{if(renewing===task)renewing=null}
}
function invalidSession(e){return [400,401,403].includes(e?.status)}

function group(rows){
 const groups=new Map();
 for(const r of rows){
 const status=typeof r.status==='string'&&r.status?r.status:'unknown';
 const currency=typeof r.currency==='string'&&/^[A-Z]{3}$/.test(r.currency)?r.currency:'—';
 const key=JSON.stringify([status,currency]);if(!groups.has(key))groups.set(key,{status,currency,count:0,total:0,priced:0});
 const g=groups.get(key);g.count++;
 if(typeof r.total==='number'&&Number.isFinite(r.total)&&r.total>=0){g.total+=r.total;g.priced++}
 }
 return [...groups.values()];
}
const labels={cancelled:'Отменён',closed:'Закрыт',open:'Активный',unknown:'Не указан'};
function setStatus(s){$('#status').textContent=s;const hint=$('#login-message');if(hint)hint.textContent=s}
function clear(forget=true){if(forget)forgetSession();token=null;refreshToken=null;expiresAt=0;renewing=null;seq++;clearSupplies();ledgerTab='all';preorderFinanceSync='unknown';if($('#ledger-search'))$('#ledger-search').value='';if($('#ledger-period'))$('#ledger-period').value='all';if($('#ledger-filter-status'))$('#ledger-filter-status').textContent='';if(window.ASTIPreorders)window.ASTIPreorders.clear();if(window.ASTIStockEditor){window.ASTIStockEditor.clear();$('#preorder-list').replaceChildren();$('#sale-history-rows').replaceChildren();$('#sale-history-status').textContent='';}stock=[];publishStock();ledger=[];pending=null;resetPurchase();renderMoneyGuide();if($('#purchase-calc'))$('#purchase-calc').hidden=true;$('#ledger-form').reset?.();backupReady(false);clearAnalytics();clearRestock();$('#ledger-form').hidden=true;$('#ledger-metrics').replaceChildren();$('#ledger-rows').replaceChildren();$('#ledger-status').textContent='';$('#stock-rows').replaceChildren();$('#stock-metrics').replaceChildren();$('#stock-search').value='';$('#stock-status').textContent='';$('#workspace').hidden=true;$('#metrics').replaceChildren();$('#rows').replaceChildren();$('#logout').hidden=true;$('#refresh').hidden=true;$('#login').hidden=false}
function format(n,c){try{return new Intl.NumberFormat('ru-RU',{style:'currency',currency:c}).format(n)}catch{return n.toLocaleString('ru-RU')}}
function render(rows){
 const groups=group(rows);
 $('#metrics').replaceChildren();$('#rows').replaceChildren();
 for(const [name,n] of [['Всего записей',rows.length],['Закрытых',rows.filter(r=>r.status==='closed').length],['Отменённых',rows.filter(r=>r.status==='cancelled').length],['Другие статусы',rows.filter(r=>!['closed','cancelled'].includes(r.status)).length]]){
 const el=document.createElement('div'),label=document.createElement('small'),value=document.createElement('div');el.className='card';label.textContent=name;value.className='num';value.textContent=n;el.append(label,value);$('#metrics').append(el)}
 for(const g of groups){const tr=document.createElement('tr');for(const v of [Object.hasOwn(labels,g.status)?labels[g.status]:g.status,g.count,g.currency,g.priced?format(g.total,g.currency)+(g.priced<g.count?' (неполная)':''):'—']){const td=document.createElement('td');td.textContent=v;tr.append(td)}$('#rows').append(tr)}
}
async function request(path,method='GET',body,auth=token,extra={}){
 if(!cfg?.SUPABASE_ANON_KEY||new URL(cfg.SUPABASE_URL).origin!==origin)throw Error('config');
 if(auth&&auth===token&&refreshToken&&!path.startsWith('/auth/')){await ensureSession();if(!token)throw Error('session');auth=token}
 const headers={apikey:cfg.SUPABASE_ANON_KEY,...extra};
 if(auth)headers.Authorization='Bearer '+auth;
 if(body!==undefined)headers['Content-Type']='application/json';
 const res=await fetch(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});
 if(!res.ok){const e=Error('request');e.status=res.status;if(path.startsWith('/auth/')){try{const data=await res.json();e.code=typeof data.error_code==='string'?data.error_code:undefined}catch{}}throw e}
 return res;
}
function publishStock(){window.dispatchEvent?.(new CustomEvent('asti-stock',{detail:stock.filter(r=>r.stock<=2).slice(0,5).map(r=>({name:r.name,stock:r.stock}))}))}
function renderStock(){
 $('#stock-metrics').replaceChildren();$('#stock-rows').replaceChildren();
 for(const [name,n] of [['Карточек в наличии',stock.length],['Единиц товара',stock.reduce((a,r)=>a+r.stock,0)],['Низкий остаток',stock.filter(r=>r.stock<=2).length]]){const el=document.createElement('div'),label=document.createElement('small'),value=document.createElement('div');el.className='card';label.textContent=name;value.className='num';value.textContent=n;el.append(label,value);$('#stock-metrics').append(el)}
 const q=$('#stock-search').value.trim().toLocaleLowerCase('ru');
 for(const r of stock.filter(r=>r.name.toLocaleLowerCase('ru').includes(q))){const tr=document.createElement('tr');for(const v of [r.name,r.price===null?'—':format(r.price,'RUB'),r.stock]){const td=document.createElement('td');td.textContent=v;tr.append(td)}$('#stock-rows').append(tr)}
}
async function loadStock(ticket){
 const q=new URLSearchParams({select:'id,name,price,stock',is_published:'eq.true',status:'eq.in_stock',stock:'gt.0',order:'id.asc'});
 const rows=[];
 try{
 for(let offset=0;offset<100000;offset+=200){
 const batch=await (await request('/rest/v1/products?'+q+'&limit=200&offset='+offset)).json();
 if(ticket!==seq)return;
 if(!Array.isArray(batch)||!batch.every(r=>typeof r.name==='string'&&Number.isSafeInteger(r.stock)&&r.stock>0&&(r.price===null||(typeof r.price==='number'&&Number.isFinite(r.price)))))throw Error('format');
 rows.push(...batch);if(batch.length<200){stock=rows.sort((a,b)=>a.stock-b.stock||a.name.localeCompare(b.name,'ru'));renderStock();$('#stock-status').textContent='Актуальные опубликованные остатки';renderRestock();publishStock();return}
 }throw Error('limit');
 }catch(e){if(ticket===seq){stock=[];publishStock();clearRestock();$('#stock-metrics').replaceChildren();$('#stock-rows').replaceChildren();$('#stock-status').textContent='Склад недоступен. Обновите позже.';}}
}
$('#stock-search').addEventListener('input',()=>{if(token&&!$('#workspace').hidden&&$('#stock-status').textContent==='Актуальные опубликованные остатки')renderStock()});

const kinds={contribution:'Вложение',repayment:'Возврат вложений',purchase:'Закупка',shipping:'Доставка закупки',sale:'Оплаченная продажа',preorder_receipt:'Оплата предзаказа',preorder_sale:'Выручка по выданному предзаказу',cogs:'Себестоимость продаж',expense:'Прочий расход'};
const partners={timur:'Тимур',said:'Саид'};
function ledgerTotals(rows){
 const t={contribution:0n,repayment:0n,purchase:0n,shipping:0n,sale:0n,preorder_receipt:0n,preorder_sale:0n,cogs:0n,expense:0n,timur:0n,said:0n};
 for(const r of rows){const a=BigInt(r.amount_minor);t[r.kind]+=a;if(r.kind==='contribution')t[r.partner]+=a;if(r.kind==='repayment')t[r.partner]-=a}
 return {...t,revenue:t.sale+t.preorder_sale,gross:t.sale+t.preorder_sale-t.cogs,net:t.sale+t.preorder_sale-t.cogs-t.expense,cash:t.contribution-t.repayment-t.purchase-t.shipping+t.sale+t.preorder_receipt-t.expense};
}
function rub(n){const a=n<0n?-n:n;return (n<0n?'−':'')+new Intl.NumberFormat('ru-RU').format(a/100n)+','+String(a%100n).padStart(2,'0')+' ₽'}
function moneyBreakdown(t){
 return {cash:t.cash,profit:t.net,cashLines:[['Вложения партнёров',t.contribution],['Получено от продаж со склада',t.sale],['Получено по предзаказам',t.preorder_receipt??0n],['Возврат вложений',-t.repayment],['Оплата товара',-t.purchase],['Оплата доставки',-t.shipping],['Другие расходы',-t.expense]],profitLines:[['Выручка по продажам',t.sale],['Выручка по выданным предзаказам',t.preorder_sale??0n],['Себестоимость проданных вещей',-t.cogs],['Другие расходы',-t.expense]]};
}
function renderMoneyGuide(t=null){
 const root=$('#money-guide-values'),status=$('#money-guide-status');
 if(!root?.replaceChildren||!status)return;
 root.replaceChildren();
 if(!t||!ledger.length){status.textContent=t?'Журнал пуст. Внесите фактические операции.':'Финансовые данные недоступны.';return}
 status.textContent='По внесённым операциям за всё время; не остаток банковского счёта.';
 const d=moneyBreakdown(t);
 for(const [label,total,lines] of [['Деньги по журналу',d.cash,d.cashLines],['Расчётная чистая прибыль',d.profit,d.profitLines]]){
  const hero=document.createElement('div'),caption=document.createElement('small'),value=document.createElement('strong');hero.className='money-total';caption.textContent=label;value.textContent=rub(total);hero.append(caption,value);root.append(hero);
  for(const [name,n] of lines){const row=document.createElement('div'),a=document.createElement('span'),b=document.createElement('strong');row.className='money-line';a.textContent=name;b.textContent=(n>0n?'+ ':'')+rub(n);row.append(a,b);root.append(row)}
 }
}
function purchaseCalculation(values){
 const qty=Number(values.qty),yuan=Number(values.cny),rate=Number(values.rate);
 if(!Number.isSafeInteger(qty)||qty<1||qty>100000||!String(values.cny??'').trim()||!String(values.rate??'').trim()||!Number.isFinite(yuan)||yuan<=0||!Number.isFinite(rate)||rate<=0)throw Error('purchase');
 const goods=Math.round(qty*yuan*rate*100);
 if(!Number.isSafeInteger(goods)||goods<=0||goods>100000000000)throw Error('purchase');
 let delivery=null,grams=null;
 if(String(values.weight??'').trim()){
  const w=Number(values.weight);
  if(!Number.isFinite(w)||w<=0||w>1000)throw Error('weight');
  grams=Math.round(w*1000)*qty;if(!Number.isSafeInteger(grams)||grams<=0)throw Error('weight');
  if(String(values.tariff??'').trim()){
   const tariff=Number(values.tariff);if(!Number.isFinite(tariff)||tariff<0)throw Error('tariff');
   delivery=Math.round(grams*tariff/10);if(!Number.isSafeInteger(delivery)||delivery>100000000000||goods+delivery>100000000000)throw Error('weight');
  }
 }
 return {qty,goods,delivery,grams,total:delivery===null?null:goods+delivery};
}
function parseRetailPrice(raw){
 const m=String(raw).trim().replace(',','.').match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
 if(!m)throw Error('retail');const n=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n<=0||n>100000000000)throw Error('retail');return n;
}
function purchaseDetails(v){
 const c=purchaseCalculation(v);
 const name=String(v.name||'').trim(),type=String(v.type||'').trim(),color=String(v.color||'').trim(),size=String(v.size||'').trim(),comment=String(v.comment||'').trim(),raw=String(v.link||'').trim();
 if(!name||name.length>160||!type||type.length>80||color.length>80||size.length>40||comment.length>500||raw.length>2000)throw Error('details');
 let link=null;if(raw){const u=new URL(raw);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('link');link=u.href}
 const retail=String(v.retail??'').trim();
 const retailMinor=retail?parseRetailPrice(retail):null;
 const revenue=retailMinor===null?null:retailMinor*c.qty;
 if(revenue!==null&&(!Number.isSafeInteger(revenue)||revenue>100000000000))throw Error('retail');
 const profit=revenue===null||c.total===null?null:revenue-c.total;
 return {retail_minor:retailMinor,revenue_estimate_minor:revenue,profit_estimate_minor:profit,margin_pct:profit===null?null:profit/revenue*100,name,type,color,size,comment,link,qty:c.qty,price_cny:Number(v.cny),rate:Number(v.rate),weight_g:c.grams===null?null:c.grams/c.qty,tariff_rub_kg:String(v.tariff??'').trim()?Number(v.tariff):null,goods_minor:c.goods,shipping_estimate_minor:c.delivery,total_estimate_minor:c.total};
}
function purchaseBatch(v,extra=[]){
 if(!Array.isArray(extra)||extra.length>39)throw Error('variants');
 const variants=[v,...extra.map(x=>({...v,...x}))].map(x=>purchaseDetails(x));
 const total=(key)=>variants.some(x=>x[key]===null)?null:variants.reduce((a,x)=>a+x[key],0);
 const goods=total('goods_minor'),delivery=total('shipping_estimate_minor'),qty=total('qty');
 const grams=variants.some(x=>x.weight_g===null)?null:variants.reduce((a,x)=>a+x.weight_g*x.qty,0);
 if(!Number.isSafeInteger(goods)||goods>100000000000||qty>100000||delivery!==null&&(!Number.isSafeInteger(delivery)||goods+delivery>100000000000))throw Error('total');
 const revenue=total('revenue_estimate_minor');
 if(revenue!==null&&(!Number.isSafeInteger(revenue)||revenue>100000000000))throw Error('retail');
 const profit=revenue===null||delivery===null?null:revenue-goods-delivery;
 const base=variants[0],uniform=key=>variants.every(x=>x[key]===base[key])?base[key]:null;
 return {...base,qty,retail_minor:uniform('retail_minor'),revenue_estimate_minor:revenue,profit_estimate_minor:profit,margin_pct:profit===null?null:profit/revenue*100,color:uniform('color'),size:uniform('size'),price_cny:uniform('price_cny'),weight_g:uniform('weight_g'),total_weight_g:grams,goods_minor:goods,shipping_estimate_minor:delivery,total_estimate_minor:delivery===null?null:goods+delivery,variants:variants.map(x=>({color:x.color,size:x.size,qty:x.qty,price_cny:x.price_cny,retail_minor:x.retail_minor,revenue_estimate_minor:x.revenue_estimate_minor,profit_estimate_minor:x.profit_estimate_minor,margin_pct:x.margin_pct,weight_g:x.weight_g,goods_minor:x.goods_minor,shipping_estimate_minor:x.shipping_estimate_minor}))};
}
let extraPurchaseRows=[];
function purchaseExtras(){return extraPurchaseRows.map(row=>Object.fromEntries(Object.entries(row.fields).map(([k,input])=>[k,input.value])))}
function addPurchaseVariant(){
 const root=$('#buy-extra-variants');if(!root?.append||extraPurchaseRows.length>=39)return;
 const previous=extraPurchaseRows.length?purchaseExtras().at(-1):purchaseValues();
 const node=document.createElement('section'),head=document.createElement('div'),title=document.createElement('strong'),remove=document.createElement('button'),grid=document.createElement('div');
 node.className='purchase-variant';head.className='purchase-variant-head';title.textContent='Дополнительный вариант';remove.type='button';remove.textContent='Убрать';head.append(title,remove);grid.className='form-grid';node.append(head,grid);
 const fields={};
 for(const [key,label,initial] of [['color','Цвет',previous.color||''],['size','Размер',''],['qty','Количество','1'],['cny','Закупка за шт., ¥',previous.cny||''],['retail','Продажа за шт., ₽',previous.retail||''],['weight','Вес за шт., кг',previous.weight||'']]){
  const l=document.createElement('label'),i=document.createElement('input');l.textContent=label;i.type=['qty','cny','retail','weight'].includes(key)?'number':'text';i.value=initial;
  if(i.type==='number'){i.min=key==='qty'?'1':key==='cny'||key==='retail'?'0.01':'0.001';i.step=key==='qty'?'1':key==='cny'||key==='retail'?'0.01':'0.001'}else i.maxLength=key==='color'?80:40;
  l.append(i);grid.append(l);fields[key]=i;i.addEventListener('input',updatePurchaseCalc);
  const values=key==='color'?['Чёрный','Белый','Серый','Коричневый','Синий','Зелёный','Бежевый']:key==='size'?['XS','S','M','L','XL','XXL','ONE SIZE']:key==='qty'?['−','+']:[];
  if(values.length){const chips=document.createElement('div');chips.className='purchase-chips';const buttons=[];const sync=()=>{for(const [v,b] of buttons)b.setAttribute('aria-pressed',String(i.value===v))};
   for(const v of values){const b=document.createElement('button');b.type='button';b.textContent=v;b.onclick=()=>{i.value=key==='qty'?String(Math.max(1,Math.min(100000,(Number(i.value)||1)+(v==='+'?1:-1)))):v;sync();updatePurchaseCalc()};buttons.push([v,b]);chips.append(b)}i.addEventListener('input',sync);sync();l.append(chips)}
 }
 const row={node,fields};remove.onclick=()=>{extraPurchaseRows=extraPurchaseRows.filter(x=>x!==row);node.remove();updatePurchaseCalc()};extraPurchaseRows.push(row);root.append(node);updatePurchaseCalc();
}
const purchaseKeys=['name','type','color','size','link','comment','qty','cny','retail','rate','weight','tariff'];
function purchaseValues(){return Object.fromEntries(purchaseKeys.map(k=>[k,$('#buy-'+k)?.value||'']))}
function resetPurchase(){extraPurchaseRows=[];$('#buy-extra-variants')?.replaceChildren?.();for(const k of purchaseKeys.filter(k=>!['rate','tariff'].includes(k))){const node=$('#buy-'+k);if(node)node.value=k==='qty'?'1':''}for(const key of ['type','color','size']){const n=$('#buy-'+key);if(n)n.dispatchEvent?.(new Event('input'))}}
function setupPurchaseChips(){
 const options={type:['Футболка','Поло','Лонгслив','Рубашка','Свитер','Зип-худи','Худи','Брюки','Джинсы','Шорты','Куртка','Бомбер','Пуховик','Обувь','Сумка','Ремень','Аксессуары','Другое'],color:['Чёрный','Белый','Серый','Коричневый','Синий','Зелёный','Бежевый'],size:['XS','S','M','L','XL','XXL','ONE SIZE']};
 for(const [key,values] of Object.entries(options)){
  const root=$('#buy-'+key+'-chips'),input=$('#buy-'+key);if(!root?.append||!input)continue;
  const buttons=[];const sync=()=>{for(const [v,b] of buttons)b.setAttribute?.('aria-pressed',String(input.value===v))};
  for(const v of values){const b=document.createElement('button');b.type='button';b.textContent=v;b.addEventListener('click',()=>{input.value=v;sync();updatePurchaseCalc()});root.append(b);buttons.push([v,b])}input.addEventListener('input',sync);sync();
 }
}
function updatePurchaseCalc(){
 const result=$('#buy-result'),button=$('#buy-apply');
 if(!result||!button)return;
 const source=$('#preorder-form')?.elements;
 if($('#buy-rate'))$('#buy-rate').value=source?.rate?.value||'';
 if($('#buy-tariff'))$('#buy-tariff').value=source?.tariff?.value||'';
 try{
  const v=purchaseValues();const d=purchaseBatch({...v,name:v.name||'Товар',type:v.type||'Тип'},purchaseExtras());const c={qty:d.qty,goods:d.goods_minor,delivery:d.shipping_estimate_minor,grams:d.total_weight_g,total:d.total_estimate_minor};
  result.textContent='Всего вещей: '+c.qty+' шт.\nТовар: '+rub(BigInt(c.goods))+'\nОбщий вес: '+(c.grams===null?'Не указан':(c.grams/1000).toLocaleString('ru-RU')+' кг')+'\nДоставка (оценка): '+(c.delivery===null?'Не рассчитана':rub(BigInt(c.delivery)))+'\nСебестоимость за шт.: '+(c.total===null?'Не рассчитана':rub(BigInt(Math.round(c.total/c.qty))))+'\nВсего с доставкой: '+(c.total===null?'Не рассчитано':rub(BigInt(c.total)))+'\nОжидаемая выручка: '+(d.revenue_estimate_minor===null?'Не указана':rub(BigInt(d.revenue_estimate_minor)))+'\nОжидаемая валовая прибыль: '+(d.profit_estimate_minor===null?'Не рассчитана':rub(BigInt(d.profit_estimate_minor)))+'\nМаржинальность: '+(d.margin_pct===null?'Не рассчитана':d.margin_pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%');
  button.disabled=busy||!token||!$('#buy-name')?.value?.trim()||!$('#buy-type')?.value?.trim();
  return c;
 }catch{result.textContent='Укажите количество, цену в юанях и сохраните курс в настройках предзаказов.';button.disabled=true;return null}
}
function purchaseVisibility(){
 const panel=$('#purchase-calc');if(!panel)return;
 panel.hidden=$('#ledger-kind').value!=='purchase';
 if(!panel.hidden)updatePurchaseCalc();
}
for(const k of purchaseKeys)$('#buy-'+k)?.addEventListener('input',updatePurchaseCalc);setupPurchaseChips();$('#buy-add-variant')?.addEventListener('click',addPurchaseVariant);
$('#buy-apply')?.addEventListener('click',()=>{
 if(!token||busy||pending||$('#ledger-form').hidden||$('#ledger-kind').value!=='purchase')return;
 const c=updatePurchaseCalc(),name=$('#buy-name').value.trim();if(!c||!name)return;try{purchaseBatch(purchaseValues(),purchaseExtras())}catch{$('#buy-result').textContent='Проверьте тип вещи, ссылку и характеристики.';return}
 const fields=$('#ledger-form').elements;fields.amount.value=(c.goods/100).toFixed(2);
 fields.note.value=([name,c.qty+' шт.',(extraPurchaseRows.length+1)+' вариант(ов)'].join(' · ')).slice(0,300);
 fields.amount.focus?.();
});
function parseAmount(raw){const m=String(raw).trim().replace(',','.').match(/^(\d{1,10})(?:\.(\d{1,2}))?$/);if(!m)throw Error('amount');const a=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));if(!Number.isSafeInteger(a)||a<=0||a>100000000000)throw Error('amount');return a}
function ledgerRender(){
 const t=ledgerTotals(ledger);$('#ledger-metrics').replaceChildren();$('#ledger-rows').replaceChildren();
 for(const [name,n] of [['Вложения Тимура за вычетом возврата',t.timur],['Вложения Саида за вычетом возврата',t.said],['Закупки',t.purchase],['Доставка',t.shipping],['Выручка всего',t.revenue],['Себестоимость продаж',t.cogs],['Валовая прибыль',t.gross],['Прочие расходы',t.expense],['Расчётная чистая прибыль',t.net],['Движение денег по журналу',t.cash],['Продажи со склада',t.sale],['Оплаты предзаказов',t.preorder_receipt],['Выручка по выданным предзаказам',t.preorder_sale],['Вложения всего за вычетом возвратов',t.contribution-t.repayment]]){
 const el=document.createElement('div'),label=document.createElement('small'),value=document.createElement('div');el.className='card';label.textContent=name;value.className='num';value.textContent=rub(n);el.append(label,value);$('#ledger-metrics').append(el)}
 renderLedgerRows();renderMoneyGuide(t);
}
const ledgerGroups={all:Object.keys(kinds),sale:['sale','preorder_receipt','preorder_sale','cogs'],purchase:['purchase','shipping'],expense:['expense'],partners:['contribution','repayment']};
function filterLedger(rows,tab,query,period,today){
 const valid=ledgerGroups[tab]||ledgerGroups.all,q=query.trim().toLocaleLowerCase('ru');
 const start=new Date(today+'T12:00:00Z');start.setUTCDate(start.getUTCDate()-6);const week=start.toISOString().slice(0,10);
 return rows.filter(r=>valid.includes(r.kind)&&(period==='today'?r.day===today:period==='week'?r.day>=week&&r.day<=today:period==='month'?r.day.startsWith(today.slice(0,7))&&r.day<=today:true)&&[r.day,kinds[r.kind],partners[r.partner]||'',r.note,r.amount_minor/100,...(r.purchase_details?[r.purchase_details.name,r.purchase_details.type,r.purchase_details.color,r.purchase_details.size,r.purchase_details.link,...(Array.isArray(r.purchase_details.variants)?r.purchase_details.variants.flatMap(v=>[v.color,v.size]):[])]:[])].join(' ').toLocaleLowerCase('ru').includes(q));
}
function renderLedgerRows(){
 const root=$('#ledger-rows');root.replaceChildren();
 const filtered=filterLedger(ledger,ledgerTab,$('#ledger-search')?.value||'',$('#ledger-period')?.value||'all',ledgerDate());
 for(const r of filtered){const tr=document.createElement('tr');for(const v of [r.day,kinds[r.kind],partners[r.partner]||'—',rub(BigInt(r.amount_minor)),r.note]){const td=document.createElement('td');td.textContent=v;tr.append(td)}const d=r.purchase_details;if(d&&typeof d==='object'){const details=document.createElement('details'),summary=document.createElement('summary');details.className='purchase-history-detail';summary.textContent='Характеристики закупки';details.append(summary);for(const [label,value] of [['Название',d.name],['Тип',d.type],['Цвет',d.color],['Размер',d.size],['Количество',d.qty],['Цена за шт., ¥',d.price_cny],['Курс',d.rate],['Вес за шт., кг',d.weight_g==null?null:d.weight_g/1000],['Тариф, ₽/кг',d.tariff_rub_kg],['Доставка (оценка)',Number.isSafeInteger(d.shipping_estimate_minor)?rub(BigInt(d.shipping_estimate_minor)):null],['Планируемая выручка',Number.isSafeInteger(d.revenue_estimate_minor)?rub(BigInt(d.revenue_estimate_minor)):null],['Ожидаемая валовая прибыль',Number.isSafeInteger(d.profit_estimate_minor)?rub(BigInt(d.profit_estimate_minor)):null],['Маржинальность',typeof d.margin_pct==='number'?d.margin_pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%':null],['Примечание',d.comment]]){if(value==null||value==='')continue;const p=document.createElement('p');p.textContent=label+': '+String(value);details.append(p)}if(Array.isArray(d.variants)){for(const v of d.variants){const p=document.createElement('p');p.textContent=[v.color||'Цвет не указан',v.size||'Размер не указан',v.qty+' шт.',v.price_cny+' ¥/шт.',Number.isSafeInteger(v.retail_minor)?rub(BigInt(v.retail_minor))+'/шт.':'Цена продажи не указана',typeof v.margin_pct==='number'?'Маржа '+v.margin_pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%':'',v.weight_g==null?'Вес не указан':(v.weight_g/1000)+' кг/шт.'].join(' · ');details.append(p)}}try{const u=new URL(d.link);if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password){const a=document.createElement('a');a.textContent='Открыть товар у поставщика';a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';details.append(a)}}catch{}(tr.lastElementChild||tr.lastChild).append(details)}root.append(tr)}
 const status=$('#ledger-filter-status');if(status)status.textContent=filtered.length?'Операций: '+filtered.length:'Нет операций по выбранному фильтру.';
}
window.ASTILedgerView={dashboardSnapshot(){if(!token||$('#workspace').hidden)return null;return {stock:$('#stock-status').textContent==='Актуальные опубликованные остатки'?stock.map(({name,price,stock})=>({name,price,stock})):null,ledger:$('#ledger-form').hidden?null:ledger.map(({day,kind,amount_minor})=>({day,kind,amount_minor}))}},filterLedger,purchaseCalculation,purchaseDetails,purchaseBatch,supplyMatches,moneyBreakdown,updatePurchaseCalc,hasRows:()=>ledger.length>0,preorderFinanceSync:()=>preorderFinanceSync,setTab(tab){ledgerTab=ledgerGroups[tab]?tab:'all';if(token)renderLedgerRows()}};
$('#ledger-search')?.addEventListener('input',()=>{if(token)renderLedgerRows()});
$('#ledger-period')?.addEventListener('change',()=>{if(token)renderLedgerRows()});
function partnerToggle(){const yes=['contribution','repayment'].includes($('#ledger-kind').value);$('#ledger-partner-label').hidden=!yes;$('#ledger-partner').required=yes;$('#ledger-partner').disabled=!yes}
function ledgerDate(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
let supplyEvents=[],supplyReady=false,supplyAdmin=false,supplyBusy=false;
function clearSupplies(){
 supplyEvents=[];supplyReady=false;supplyAdmin=false;supplyBusy=false;
 $('#supply-list')?.replaceChildren?.();if($('#supply-status'))$('#supply-status').textContent='';
}
function purchaseVariants(d){return Array.isArray(d?.variants)&&d.variants.length?d.variants:[d]}
function supplyMatches(p,d){
 if(!p||!Array.isArray(p.colors)||!p.colors.length||!Number.isSafeInteger(p.stock)||p.stock<0)return false;
 let stock=0;for(const c of p.colors){if(!c.stock_by_size||Array.isArray(c.stock_by_size)||typeof c.stock_by_size!=='object')return false;for(const n of Object.values(c.stock_by_size)){if(!Number.isSafeInteger(n)||n<0)return false;stock+=n}}
 if(stock!==p.stock)return false;
 return purchaseVariants(d).every(v=>v?.color&&v?.size&&p.colors.filter(c=>String(c.name||'').trim().toLocaleLowerCase('ru')===String(v.color).trim().toLocaleLowerCase('ru')&&Object.hasOwn(c.stock_by_size,String(v.size).trim())).length===1);
}
async function loadSupplies(ticket){
 const root=$('#supply-list'),status=$('#supply-status');if(!root||!status)return;
 supplyReady=false;supplyEvents=[];supplyAdmin=false;root.replaceChildren();status.textContent='Загрузка поставок…';
 try{
  const result=[];for(let offset=0;offset<100000;offset+=200){
   const q=new URLSearchParams({select:'purchase_id,stage,product_id,quantity,shipping_minor,total_cost_minor,details,created_at',order:'purchase_id.asc,stage.asc',limit:200,offset});
   const batch=await (await request('/rest/v1/asti_os_supply_events?'+q)).json();if(ticket!==seq)return;if(!Array.isArray(batch))throw Error('format');
   result.push(...batch);if(batch.length<200){supplyEvents=result;supplyReady=true;break}
  }
  if(!supplyReady)throw Error('limit');
  if(ledger.some(r=>r.kind==='purchase'&&r.amount_minor>0&&r.purchase_details))supplyAdmin=await (await request('/rest/v1/rpc/is_admin','POST',{})).json()===true;
  if(ticket!==seq)return;renderSupplies();
 }catch{if(ticket===seq){clearSupplies();status.textContent='Поставки недоступны. Обновите страницу.'}}
}
function supplyEl(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node}
function supplyAction(label,fn){const b=supplyEl('button',label,'primary');b.type='button';b.disabled=!supplyAdmin||supplyBusy;b.addEventListener('click',fn);return b}
function renderSupplies(){
 const root=$('#supply-list'),status=$('#supply-status');if(!root||!status||!supplyReady)return;
 root.replaceChildren();
 const purchases=ledger.filter(r=>r.kind==='purchase'&&r.amount_minor>0&&r.purchase_details);
 status.textContent=purchases.length?'Закупок с характеристиками: '+purchases.length:'Пока нет закупок с характеристиками. Оформите закупку ниже.';
 for(const r of purchases){
  const d=r.purchase_details,events=supplyEvents.filter(e=>e.purchase_id===r.id),receipt=events.find(e=>e.stage==='received'),arrived=events.some(e=>e.stage==='arrived'),transit=events.some(e=>e.stage==='transit');
  const box=supplyEl('article',undefined,'supply-card');box.append(supplyEl('h3',d.name||r.note),supplyEl('small',r.day+' · Оплата товара '+rub(BigInt(r.amount_minor))));
  const steps=supplyEl('div',undefined,'supply-steps');
  for(const [label,done] of [['Закуплено',true],['В пути',transit],['Прибыло',arrived],['На складе',Boolean(receipt)]])steps.append(supplyEl('span',label,done?'done':''));
  box.append(steps,supplyEl('p',purchaseVariants(d).map(v=>[v?.color||'Цвет не указан',v?.size||'Размер не указан',v?.qty+' шт.'].join(' · ')).join('\n'),'supply-variants'));
  if(receipt){box.append(supplyEl('p','Принято: '+receipt.quantity+' шт. · Фактическая себестоимость '+rub(BigInt(receipt.total_cost_minor)),'supply-cost'));
   if(Array.isArray(receipt.details))for(const v of receipt.details)box.append(supplyEl('small',[v.color,v.size,v.qty+' шт.',rub(BigInt(Math.round(v.total_minor/v.qty)))+'/шт. (средняя в этой партии)'].join(' · ')));
  }else if(!supplyAdmin)box.append(supplyEl('p','Для изменения этапа нужны права администратора.','hint'));
  else if(!arrived){const next=transit?'arrived':'transit';box.append(supplyAction(transit?'Отметить прибытие':'Отметить отправку',()=>supplyStep(r,next,{},box)))}
  else{box.append(supplyAction('Принять на склад',()=>prepareReceipt(r,box)))}
  root.append(box);
 }
}
async function prepareReceipt(r,box){
 if(!token||!supplyAdmin||supplyBusy)return;
 const existing=box.querySelector?.('.receipt-form');if(existing)return;
 const form=supplyEl('div',undefined,'receipt-form'),msg=supplyEl('p','Ищем подходящие карточки…','hint');form.append(msg);box.append(form);
 const ticket=seq;
 try{
  const products=[];for(let offset=0;offset<100000;offset+=200){const q=new URLSearchParams({select:'id,name,colors,stock,updated_at',is_published:'eq.true',is_external:'eq.false',status:'in.(in_stock,out_of_stock)',order:'name.asc,id.asc',limit:200,offset});const batch=await(await request('/rest/v1/products?'+q)).json();if(ticket!==seq)return;if(!Array.isArray(batch))throw Error('format');products.push(...batch);if(batch.length<200)break}
  const matching=products.filter(p=>supplyMatches(p,r.purchase_details));
  msg.textContent=matching.length?'Выберите существующую карточку или создайте новую. Не принимайте товар, уже добавленный вручную.':'Нет существующей карточки с точными вариантами. Для действительно новой вещи можно создать карточку ниже. Не создавайте дубликат существующего товара.';
  const label=supplyEl('label','Карточка товара в ASTI Shop'),select=supplyEl('select'),placeholder=supplyEl('option','Выберите товар');placeholder.value='';select.append(placeholder);const newOption=supplyEl('option','+ Создать новую карточку');newOption.value='new';select.append(newOption);for(const p of matching){const o=supplyEl('option',p.name+' · '+p.stock+' шт.');o.value=p.id;select.append(o)}label.append(select);
  const shippingLabel=supplyEl('label','Фактическая доставка этой закупки, ₽'),shipping=supplyEl('input');shipping.type='number';shipping.min='0';shipping.step='0.01';shipping.placeholder='Введите сумму (0 — без доставки)';shippingLabel.append(shipping);
  const newFields=supplyEl('div',undefined,'receipt-new');newFields.hidden=true;
  const makeField=(label,value,type='text')=>{const l=supplyEl('label',label),i=supplyEl('input');i.type=type;i.value=value??'';l.append(i);newFields.append(l);return i};
  const d=r.purchase_details;
  const name=makeField('Название товара',d.name||'');name.maxLength=200;
  const cats={jackets:'Куртки и пуховики',tshirts:'Футболки',polo:'Поло',zip:'Зип-худи',hoodies:'Худи',sweaters:'Свитеры',jeans:'Джинсы',pants:'Брюки',shorts:'Шорты',shirts:'Рубашки',suits:'Костюмы',shoes:'Обувь',hats:'Головные уборы',bags:'Сумки и аксессуары'};
  const categoryLabel=supplyEl('label','Категория магазина'),category=supplyEl('select'),none=supplyEl('option','Выберите категорию');none.value='';category.append(none);for(const [key,value] of Object.entries(cats)){const o=supplyEl('option',value);o.value=key;category.append(o)}categoryLabel.append(category);newFields.append(categoryLabel);
  const typeMap={'Футболка':'tshirts','Поло':'polo','Рубашка':'shirts','Свитер':'sweaters','Зип-худи':'zip','Худи':'hoodies','Брюки':'pants','Джинсы':'jeans','Шорты':'shorts','Куртка':'jackets','Бомбер':'jackets','Пуховик':'jackets','Обувь':'shoes','Сумка':'bags','Ремень':'bags','Аксессуары':'bags'};
  category.value=typeMap[d.type]||'';
  const retail=makeField('Цена продажи в магазине, ₽',Number.isSafeInteger(d.retail_minor)&&d.retail_minor%100===0?d.retail_minor/100:'','number');retail.min='1';retail.step='1';
  const photosLabel=supplyEl('label','Ссылки на фотографии (по одной на строку)'),photos=supplyEl('textarea');photos.rows=4;photos.placeholder='https://asti-shop.ru/...';photosLabel.append(photos);newFields.append(photosLabel);
  const description=makeField('Описание (необязательно)','');description.maxLength=3000;
  const confirmLabel=supplyEl('label','Подтверждаю публикацию новой карточки с этими фотографиями и ценой'),confirm=supplyEl('input');confirm.type='checkbox';confirmLabel.prepend(confirm);newFields.append(confirmLabel);
  newFields.append(supplyEl('p','Магазин использует одну розничную цену на карточку. Если варианты имеют разные плановые цены, выберите единую цену вручную. Фото нужны настоящие, предварительно загруженные в ASTI Shop.','hint'));
  select.addEventListener('change',()=>{newFields.hidden=select.value!=='new'});
  form.append(label,newFields,shippingLabel,supplyEl('p','Сумма доставки здесь нужна для себестоимости. Оплату доставки запишите в финансах отдельно, если ещё не записали.','hint'));
  const b=supplyAction('Подтвердить приёмку',()=>{
   const p=matching.find(x=>x.id===select.value);let n;
   try{if((!p&&select.value!=='new')||!shipping.value.trim())throw Error('fields');n=shipping.value.trim()==='0'||/^0[.,]0{1,2}$/.test(shipping.value.trim())?0:parseAmount(shipping.value)}
   catch{msg.textContent='Выберите карточку и укажите фактическую доставку.';return}
   if(select.value==='new'){
    const images=photos.value.trim().split(/\s+/).filter(Boolean);let price=Number(retail.value);
    try{if(!confirm.checked||!name.value.trim()||!category.value||!Number.isSafeInteger(price)||price<1||price>2147483647||!images.length||images.length>15)throw Error('fields');
     for(const url of images){const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||!['asti-shop.ru','cdn.jsdelivr.net','vmxpylqftsjyzlavoqfj.supabase.co'].includes(u.hostname))throw Error('image')}
    }catch{msg.textContent='Заполните название, категорию, цену, допустимые HTTPS-ссылки на фотографии и подтвердите публикацию.';return}
    if(!window.confirm('Создать карточку «'+name.value.trim()+'» и опубликовать всю принятую закупку?'))return;
    supplyStep(r,'received',{p_shipping:n,p_name:name.value.trim(),p_category:category.value,p_price:price,p_images:images,p_description:description.value.trim()},box,'new');return;
   }
   if(!window.confirm('Принять всю закупку в «'+p.name+'»? Остаток магазина увеличится.'))return;supplyStep(r,'received',{p_product:p.id,p_version:p.updated_at,p_shipping:n},box);
  });form.append(b);
 }catch{if(ticket===seq)msg.textContent='Не удалось загрузить карточки.'}
}
async function supplyStep(r,stage,extra,box,mode='existing'){
 if(!token||!supplyAdmin||supplyBusy)return;
 const ticket=seq,status=$('#supply-status');supplyBusy=true;
 try{
  const endpoint=stage==='received'?(mode==='new'?'asti_os_receive_new':'asti_os_receive_costed'):'asti_os_supply_step';
  const result=await(await request('/rest/v1/rpc/'+endpoint,'POST',{p_purchase:r.id,...(stage==='received'?{}:{p_stage:stage}),...extra})).json();
  if(ticket!==seq)return;if(result?.stage!==stage)throw Error('response');
  await loadSupplies(ticket);if(ticket!==seq)return;
  if(stage==='received'){await loadStock(ticket);if(ticket!==seq)return;if(window.ASTIStockEditor){const guarded=(...args)=>{if(!token||ticket!==seq)throw Error('session');return request(...args)};await window.ASTIStockEditor.load(guarded,async(sale=false)=>{if(token&&ticket===seq){await loadStock(ticket);if(token&&ticket===seq&&sale){await loadLedger(ticket);if(ticket===seq)await loadSalesHistory(ticket)}if(token&&ticket===seq&&exportReady)renderDaily()}})}}
  if(ticket===seq)status.textContent=stage==='received'?'Приёмка записана. Остатки обновлены из базы.':'Этап поставки сохранён.';
 }catch{if(ticket===seq)status.textContent='Операция не подтверждена. Проверьте текущий этап и остаток после обновления. Возможно, цвета или размеры не совпадают.'}
 finally{if(ticket===seq){supplyBusy=false;if(supplyReady){const message=status.textContent;renderSupplies();status.textContent=message}}}
}
async function checkPreorderFinanceSync(ticket){
 try{await request('/rest/v1/asti_os_preorder_finance_events?select=event_key&limit=1');if(ticket===seq&&!['incomplete','rpc-error'].includes(preorderFinanceSync))preorderFinanceSync='ready'}
 catch(e){if(ticket===seq)preorderFinanceSync=e.status===404?'missing':'unknown'}
}
async function loadLedger(ticket){
 backupReady(false);$('#ledger-form').hidden=true;
 const q=new URLSearchParams({select:'id,day,kind,partner,amount_minor,note,purchase_details',order:'day.desc,id.desc'});
 const rows=[];
 try{for(let offset=0;offset<100000;offset+=200){
 const batch=await (await request('/rest/v1/asti_os_ledger?'+q+'&limit=200&offset='+offset)).json();
 if(ticket!==seq)return false;
 if(!Array.isArray(batch)||!batch.every(r=>Object.hasOwn(kinds,r.kind)&&Number.isSafeInteger(r.amount_minor)&&r.amount_minor!==0&&(!['contribution','repayment'].includes(r.kind)||Object.hasOwn(partners,r.partner))))throw Error('format');
 rows.push(...batch);if(batch.length<200){ledger=rows;ledgerRender();renderAnalytics();$('#ledger-status').textContent=rows.length?'Общий журнал обновлён.':'Журнал пуст. Добавьте первую фактическую операцию.';$('#ledger-form').hidden=false;purchaseVisibility();backupReady(true);await loadSupplies(ticket);return ticket===seq}
 }throw Error('limit')
 }catch(e){if(ticket===seq){ledger=[];clearSupplies();renderMoneyGuide();clearAnalytics();$('#ledger-metrics').replaceChildren();$('#ledger-rows').replaceChildren();$('#ledger-status').textContent='Журнал недоступен. Проверьте соединение и права доступа.'}return false}
}
$('#ledger-kind').addEventListener('change',()=>{partnerToggle();purchaseVisibility()});
$('#ledger-day').value=ledgerDate();partnerToggle();purchaseVisibility();
$('#ledger-form').addEventListener('submit',async e=>{
 e.preventDefault();if(busy||!token||$('#ledger-form').hidden)return;
 const form=e.currentTarget,fields=form.elements;
 let entry;try{
 const kind=fields.kind.value,partner=['contribution','repayment'].includes(kind)?fields.partner.value:null;
 const note=fields.note.value.trim(),day=fields.day.value;
 if(!Object.hasOwn(kinds,kind)||((kind==='contribution'||kind==='repayment')&&!Object.hasOwn(partners,partner))||!note||note.length>300||!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('fields');
 entry={day,kind,partner,amount_minor:parseAmount(fields.amount.value)*(fields.correction.checked?-1:1),note};
 if(kind==='purchase'&&!fields.correction.checked){const v=purchaseValues();if(extraPurchaseRows.length||['name','type','color','size','link','comment','cny','retail','weight'].some(k=>String(v[k]).trim()))entry.purchase_details=purchaseBatch(v,purchaseExtras())}
 }catch(e){$('#ledger-status').textContent='Проверьте дату, тип, партнёра, назначение и сумму.';return}
 const fingerprint=JSON.stringify(entry);
 if(pending&&pending.fingerprint!==fingerprint){$('#ledger-status').textContent='Предыдущая отправка не подтверждена. Сначала повторите её с прежними данными или обновите страницу и проверьте журнал.';return}
 if(!pending)pending={fingerprint,id:crypto.randomUUID()};
 const ticket=seq;lock(true);$('#ledger-status').textContent='Сохраняем…';
 try{
 await request('/rest/v1/asti_os_ledger?on_conflict=id','POST',{id:pending.id,...entry},token,{Prefer:'resolution=ignore-duplicates,return=minimal'});
 if(ticket!==seq)return;
 pending=null;form.reset();resetPurchase();$('#ledger-day').value=ledgerDate();if(ledgerTab!=='all')$('#ledger-kind').value=entry.kind;partnerToggle();purchaseVisibility();
 const loaded=await loadLedger(ticket);
 if(ticket===seq&&loaded)$('#ledger-status').textContent='Операция сохранена в общем журнале.';
 else if(ticket===seq)$('#ledger-status').textContent='Операция принята сервером, но журнал не удалось обновить.';
 }catch(e){if(ticket===seq)$('#ledger-status').textContent='Сохранение не подтверждено. Повторите с теми же данными, чтобы избежать дубля.'}
 finally{lock(false)}
});

function clearRestock(){$('#restock-rows').replaceChildren();$('#restock-summary').textContent=''}
function clearAnalytics(){$('#report-metrics').replaceChildren();$('#month-rows').replaceChildren();$('#report-text').value='';$('#report-status').textContent=''}
function addRow(root,values){const tr=document.createElement('tr');for(const v of values){const td=document.createElement('td');td.textContent=v;tr.append(td)}root.append(tr)}
function restockPlan(rows,target){if(![2,3,5,10].includes(target))target=3;return rows.filter(r=>r.stock<target).map(r=>({...r,need:target-r.stock}))}
function renderRestock(){clearRestock();const rows=restockPlan(stock,Number($('#restock-target').value)||3);for(const r of rows)addRow($('#restock-rows'),[r.name,r.stock,r.need]);$('#restock-summary').textContent='Позиций ниже цели: '+rows.length+' · До цели: '+rows.reduce((a,r)=>a+r.need,0)+' шт.'}
function margin(net,sale){if(sale<=0n)return '—';const v=net*1000n/sale;const a=v<0n?-v:v;return (v<0n?'−':'')+String(a/10n)+','+String(a%10n)+'%'}
function monthlyTotals(rows){const groups=new Map();for(const r of rows){const key=r.day.slice(0,7);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}return [...groups.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([month,entries])=>({month,...ledgerTotals(entries)}))}
function renderAnalytics(){
 clearAnalytics();const month=$('#report-month').value;const filtered=ledger.filter(r=>r.day.startsWith(month));const t=ledgerTotals(filtered);
 $('#report-status').textContent=filtered.length?'Операций за выбранный месяц: '+filtered.length:'За выбранный месяц нет записей. Это не означает отсутствие продаж.';
 for(const [name,n] of [['Выручка',rub(t.revenue)],['Валовая прибыль',rub(t.gross)],['Расчётная чистая прибыль',rub(t.net)],['Чистая маржа',margin(t.net,t.revenue)],['Движение денег',rub(t.cash)]]){
 const el=document.createElement('div'),label=document.createElement('small'),value=document.createElement('div');el.className='card';label.textContent=name;value.className='num';value.textContent=n;el.append(label,value);$('#report-metrics').append(el)}
 for(const m of monthlyTotals(ledger))addRow($('#month-rows'),[m.month,rub(m.revenue),rub(m.gross),rub(m.net),margin(m.net,m.revenue)]);
 renderDaily();
}
function renderDaily(){
 const day=$('#report-day').value;const rows=ledger.filter(r=>r.day===day),t=ledgerTotals(rows);
 const lines=['ASTI — отчёт за '+day,'Операций в журнале: '+rows.length,'Продажи со склада: '+rub(t.sale),'Оплаты по предзаказам: '+rub(t.preorder_receipt),'Выручка по выданным предзаказам: '+rub(t.preorder_sale),'Себестоимость продаж: '+rub(t.cogs),'Прочие расходы: '+rub(t.expense),'Расчётная чистая прибыль: '+rub(t.net),'Закупки: '+rub(t.purchase),'Доставка закупок: '+rub(t.shipping),'Движение денег: '+rub(t.cash)];
 if(!rows.length)lines.push('За эту дату записей нет; фактические показатели неизвестны.');
 if($('#stock-status').textContent==='Актуальные опубликованные остатки')lines.push('Склад на момент загрузки: '+stock.length+' карточек / '+stock.reduce((a,r)=>a+r.stock,0)+' шт.','Низкий остаток (1–2 шт.): '+stock.filter(r=>r.stock<=2).length+' карточек');
 else lines.push('Склад: данные недоступны.');
 $('#report-text').value=lines.join('\n');
}
$('#restock-target').addEventListener('change',()=>{if(token&&$('#stock-status').textContent==='Актуальные опубликованные остатки')renderRestock()});
$('#report-month').value=ledgerDate().slice(0,7);$('#report-day').value=ledgerDate();
$('#report-month').addEventListener('change',()=>{if(token&&!$('#ledger-form').hidden)renderAnalytics()});
$('#report-day').addEventListener('change',()=>{if(token&&!$('#ledger-form').hidden)renderDaily()});

let exportReady=false;
function backupReady(ok){exportReady=ok;$('#backup-status').textContent='';$('#copy-status').textContent='';for(const id of ['#backup-json','#backup-csv','#copy-report'])$(id).disabled=!ok||busy}
function backupJSON(rows){return JSON.stringify({format:'asti-os-ledger-v1',currency:'RUB',amountUnit:'kopeck',exportedAt:new Date().toISOString(),entries:rows.map(r=>({id:r.id,day:r.day,kind:r.kind,partner:r.partner,amount_minor:r.amount_minor,note:r.note,...(r.purchase_details?{purchase_details:r.purchase_details}:{})}))},null,2)}
function csvField(v){let s=String(v??'');if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
function backupCSV(rows){const lines=[['ID','Дата','Тип','Партнёр','Сумма в копейках','Назначение'].map(csvField).join(';')];for(const r of rows)lines.push([csvField(r.id),csvField(r.day),csvField(r.kind),csvField(r.partner),String(r.amount_minor),csvField(r.note)].join(';'));return '\uFEFF'+lines.join('\r\n')}
function downloadBackup(type){
 if(!token||!exportReady||busy)return;
 const json=type==='json';
 const blob=new Blob([json?backupJSON(ledger):backupCSV(ledger)],{type:json?'application/json':'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='asti-os-ledger-'+ledgerDate()+'.'+type;
 try{document.body.appendChild(a);a.click();$('#backup-status').textContent='Файл подготовлен. Проверьте загрузки устройства.'}catch(e){$('#backup-status').textContent='Не удалось открыть загрузку файла.'}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
$('#backup-json').addEventListener('click',()=>downloadBackup('json'));
$('#backup-csv').addEventListener('click',()=>downloadBackup('csv'));
$('#copy-report').addEventListener('click',async()=>{
 if(!token||!exportReady||busy)return;
 const ticket=seq;
 try{await navigator.clipboard.writeText($('#report-text').value);if(ticket===seq)$('#copy-status').textContent='Скопировано. Вставьте в закрытый рабочий чат.'}
 catch(e){if(ticket===seq)$('#copy-status').textContent='Не удалось скопировать автоматически. Выделите текст отчёта вручную.'}
});

async function loadSalesHistory(ticket){
 const root=$('#sale-history-rows'),status=$('#sale-history-status');
 root.replaceChildren();status.textContent='Загрузка истории продаж…';
 try{
  const q=new URLSearchParams({select:'id,product_name,variant_label,stock_before,stock_after,revenue_minor,cost_minor,created_by,created_at',order:'created_at.desc,id.desc',limit:100});
  const data=await (await request('/rest/v1/asti_os_sales?'+q)).json();
  if(ticket!==seq)return;
  if(!Array.isArray(data)||!data.every(r=>Number.isSafeInteger(r.revenue_minor)&&Number.isSafeInteger(r.cost_minor)))throw Error('format');
  for(const r of data)addRow(root,[new Date(r.created_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}),r.product_name,r.variant_label,r.stock_before+' → '+r.stock_after,rub(BigInt(r.revenue_minor)),rub(BigInt(r.cost_minor)),rub(BigInt(r.revenue_minor)-BigInt(r.cost_minor)),String(r.created_by||'').slice(0,8)]);
  status.textContent=data.length?'Последние '+data.length+' продаж через ASTI OS. Время московское.':'Продаж через склад пока нет.';
 }catch(e){if(ticket===seq)status.textContent='История продаж недоступна.'}
}
function renderPreorders(all){render(all);if(window.ASTIStockEditor){$('#preorder-list').replaceChildren();for(const r of all.slice().sort((a,b)=>String(b.order_date||'').localeCompare(String(a.order_date||''))))addRow($('#preorder-list'),[r.order_number||'—',r.order_date||'—',Object.hasOwn(labels,r.status)?labels[r.status]:r.status||'—',typeof r.total==='number'&&Number.isFinite(r.total)?format(r.total,r.currency||'RUB'):'—']);}}
async function load(ticket){
 const allowed=await (await request('/rest/v1/rpc/is_fin_member','POST',{})).json();
 if(ticket!==seq)return;
 if(allowed!==true){clear();setStatus('Нет доступа к финансовой системе.');return}
 const q=new URLSearchParams({select:'id,status:data->>status,currency:data->>currency,total:data->total,order_number:data->>orderNumber,order_date:data->>date',col:'eq.preorders',order:'id.asc'});
 const all=[];let complete=false;
 for(let offset=0;offset<100000;offset+=200){
 const result=await (await request('/rest/v1/fin_docs?'+q+'&limit=200&offset='+offset)).json();
 if(ticket!==seq)return;
 if(!Array.isArray(result))throw Error('format');
 all.push(...result);if(result.length<200){complete=true;break}
 }
 if(!complete)throw Error('limit');
 await loadStock(ticket);if(ticket!==seq)return;
 await loadLedger(ticket);if(ticket!==seq)return;
 renderPreorders(all);$('#workspace').hidden=false;$('#login').hidden=true;$('#logout').hidden=false;$('#refresh').hidden=false;setStatus('Обновлено: '+new Date().toLocaleString('ru-RU')+(sessionSaved?' · Вход сохранён в этой вкладке':' · Вход не сохранён: браузер или сервер не предоставил данные сессии'));
 const guarded=(...args)=>{if(!token||ticket!==seq)throw Error('session');return request(...args)};
 if(window.ASTIPreorders){await window.ASTIPreorders.load(guarded,async rows=>{
   if(token&&ticket===seq){
    renderPreorders(rows);
    if(['ready','incomplete','rpc-error'].includes(preorderFinanceSync)){
     try{const count=await(await guarded('/rest/v1/rpc/asti_os_reconcile_active_preorders','POST',{})).json();if(!Number.isSafeInteger(count)||count<0)throw Error('reconcile_response');preorderFinanceSync='ready'}
     catch(e){preorderFinanceSync=e.status===404?'incomplete':'rpc-error'}
    }
    await loadLedger(ticket)
   }
  });if(ticket!==seq)return;updatePurchaseCalc()}
 if(window.ASTIStockEditor){await loadSalesHistory(ticket);if(ticket!==seq)return;await window.ASTIStockEditor.load(guarded,async(sale=false)=>{if(token&&ticket===seq){await loadStock(ticket);if(token&&ticket===seq&&sale){await loadLedger(ticket);if(ticket===seq)await loadSalesHistory(ticket)}if(token&&ticket===seq&&exportReady)renderDaily()}});}
}
function lock(flag){busy=flag;$('#login').querySelector('button').disabled=flag;$('#refresh').disabled=flag;$('#ledger-submit').disabled=flag;for(const id of ['#backup-json','#backup-csv','#copy-report'])$(id).disabled=flag||!exportReady}
$('#login').addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;lock(true);const ticket=++seq;const form=e.currentTarget;
 let password=form.elements.password.value;const email=form.elements.email.value.trim();form.elements.password.value='';
 try{setStatus('Проверяем доступ…');const res=await request('/auth/v1/token?grant_type=password','POST',{email,password},null);password='';const session=await res.json();if(ticket!==seq)return;saveSession(session);await load(ticket)}
 catch(e){if(ticket===seq){clear(invalidSession(e));setStatus(e.code==='invalid_credentials'?'Неверный email или пароль. Проверьте раскладку и сохранённый пароль.':invalidSession(e)?'Сервер отклонил вход. Проверьте учётную запись.':'Не удалось загрузить данные. Проверьте соединение и повторите вход.')}}finally{password='';lock(false)}
});
$('#refresh').addEventListener('click',async()=>{if(busy||!token)return;lock(true);const ticket=seq;try{await load(ticket)}catch(e){if(ticket===seq){if(invalidSession(e)){clear();setStatus('Сессия истекла. Войдите снова.')}else setStatus('Не удалось обновить данные. Повторите попытку.')}}finally{lock(false)}});
$('#logout').addEventListener('click',()=>{const access=token;clear();setStatus('Вы вышли из ASTI OS.');if(access)request('/auth/v1/logout?scope=local','POST',undefined,access).catch(()=>{})});
async function restoreSession(){
 const saved=storedSession();if(!saved||busy)return;
 lock(true);const ticket=++seq;$('#login').hidden=true;setStatus('Восстанавливаем вход…');
 try{saveSession(saved);await ensureSession();if(ticket===seq)await load(ticket)}
 catch(e){if(ticket===seq){clear(invalidSession(e));setStatus(invalidSession(e)?'Сессия истекла. Войдите снова.':'Не удалось восстановить вход. Обновите страницу или войдите снова.')}}
 finally{lock(false)}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',restoreSession,{once:true});else restoreSession();
window.addEventListener('pageshow',e=>{if(e.persisted&&!token)restoreSession()});
})();