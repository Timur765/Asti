#!/usr/bin/env python3
"""Install reference-style ASTI OS dashboard, preserving existing workflows."""
from pathlib import Path
import os, shutil, tempfile, subprocess, re
from datetime import datetime
root=Path("/var/www/asti-preview/asti-os-v2")
html=root/"finance.html"
session=root/"js/asti-session-v3.js"
target=root/"js/asti-dashboard-v11.js"
s=html.read_text()
old_session=session.read_text()
assert "ASTI_STOCK_LAYOUT_V10" in s and "ASTI_PURCHASE_LAYOUT_V9" in s, "Install V9 and V10 first"
assert "ASTI_PURCHASE_PHOTOS" in old_session
assert all('id="'+x+'"' in s for x in ['workspace','view-overview','nav-stock','nav-finance','ledger-metrics','stock-metrics'])
assert s.count("</style>")==1 and s.count("</body>")==1
if "ASTI_REFERENCE_V11" in s:
    raise SystemExit("V11 already installed")
# Reuse the existing read-only dashboard interface if present. Older VPS builds
# expose the same ledger and stock arrays in their closure but lack this method.
new_session=old_session
if "dashboardSnapshot()" not in old_session and "dashboardSnapshot:" not in old_session:
    anchor="window.ASTILedgerView={"
    assert old_session.count(anchor)==1, "Dashboard adapter not compatible"
    method="""dashboardSnapshot(){if(!token||$('#workspace').hidden)return null;return {stock:$('#stock-status').textContent==='Актуальные опубликованные остатки'?stock.map(({name,price,stock})=>({name,price,stock})):null,ledger:$('#ledger-form').hidden||!$('#ledger-metrics').children.length&&ledger.length===0&&!/Журнал пуст/.test($('#ledger-status').textContent)?null:ledger.map(({day,kind,amount_minor})=>({day,kind,amount_minor}))}},"""
    new_session=old_session.replace(anchor,anchor+method,1)
js=r"""
'use strict';
(function(){
 const $=s=>document.querySelector(s),overview=$('#view-overview'),workspace=$('#workspace'),nav=workspace?.querySelector('.nav');
 if(!overview||!nav||$('#asti-dash'))return;
 const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
 const ns='http://www.w3.org/2000/svg';
 const svg=(tag,attrs,txt)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs||{}))n.setAttribute(k,String(v));if(txt!==undefined)n.textContent=txt;return n};
 const money=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n/100);
 const day=d=>d.toISOString().slice(0,10);
 const now=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return new Date(p.year+'-'+p.month+'-'+p.day+'T12:00:00Z')};
 const addDays=(d,n)=>{const a=new Date(d);a.setUTCDate(a.getUTCDate()+n);return a};
 const dateLabel=s=>s.slice(8)+'.'+s.slice(5,7);
 const sum=(rows,k)=>rows.reduce((a,r)=>a+(r.kind===k?r.amount_minor:0),0);
 const profit=rows=>sum(rows,'sale')-sum(rows,'cogs')-sum(rows,'expense');
 const button=(txt,fn,cls)=>{const b=el('button',cls,txt);b.type='button';b.onclick=fn;return b};
 const click=id=>document.getElementById(id)?.click();
 const legacy=el('div','asti-dash-legacy');legacy.hidden=true;
 legacy.append(...[...overview.children]);overview.append(legacy);
 const dash=el('div','asti-dash');dash.id='asti-dash';overview.prepend(dash);
 const top=el('div','asti-dash-top'),head=el('div');head.append(el('h2','','Обзор'),el('p','','ASTI OS · Управление магазином'));
 const period=el('div','asti-period');let days=30;
 for(const n of [7,30,90]){const b=button(n+' дней',()=>{days=n;render()});b.dataset.days=n;period.append(b)}
 top.append(head,period);
 const metrics=el('div','asti-dash-metrics');
 const metric=(label)=>{const card=el('section','asti-dash-card asti-metric'),name=el('div','asti-metric-label',label),value=el('strong','asti-metric-value','—'),note=el('div','asti-metric-note','');card.append(name,value,note);metrics.append(card);return {value,note}};
 const sales=metric('Выручка'),net=metric('Расчётная чистая прибыль'),stock=metric('Товаров в наличии');
 const chartCard=el('section','asti-dash-card asti-dash-chart'),chartHead=el('div','asti-chart-head'),chartTitle=el('div');
 const chartValue=el('strong','asti-chart-value','—'),chartNote=el('small','asti-chart-note',''),chart=el('div','asti-chart-wrap');
 chartTitle.append(el('h3','','Динамика выручки'),chartValue);chartHead.append(chartTitle,chartNote);chartCard.append(chartHead,chart);
 const lower=el('div','asti-dash-lower'),inventory=el('section','asti-dash-card'),operations=el('section','asti-dash-card');
 const ih=el('div','asti-dash-panel-head');ih.append(el('h3','','Состояние склада'),button('Весь склад',()=>click('nav-stock'),'asti-link-button'));
 const inventoryBody=el('div');inventory.append(ih,inventoryBody);
 const oh=el('div','asti-dash-panel-head');oh.append(el('h3','','Последние операции'),button('Финансы',()=>click('nav-finance'),'asti-link-button'));
 const ops=el('div');operations.append(oh,ops);lower.append(inventory,operations);
 const quick=el('section','asti-dash-card asti-dash-quick'),quickRow=el('div','asti-quick-row');
 quick.append(el('h3','','Быстрые действия'),quickRow);
 const quickLinks=[['+ Продажа','quick-sale'],['+ Закупка','quick-purchase'],['+ Предзаказ','quick-preorder'],['+ Расход','quick-expense'],['+ Вложение','quick-contribution'],['+ Доставка','quick-shipping']];
 const shortcuts=quickLinks.filter(([,id])=>document.getElementById(id)).map(([label,id])=>{const b=button(label,()=>click(id));quickRow.append(b);return [b,id]});
 dash.append(top,metrics,chartCard,lower,quick);
 // Search opens the existing stock search, rather than a decorative fake input.
 const search=el('form','asti-nav-search'),input=el('input');input.type='search';input.placeholder='Поиск товаров';input.setAttribute('aria-label','Поиск товаров на складе');
 search.append(input);search.onsubmit=e=>{e.preventDefault();click('nav-stock');const field=$('#stock-editor-search')||$('#stock-search');if(field){field.value=input.value;field.dispatchEvent(new Event('input',{bubbles:true}));field.focus()}};
 nav.prepend(search);
 const extraNav=[];
 for(const [tab,label,icon] of [['sale','Продажи','M5 8h14l2 13H3zM8 8V5a4 4 0 018 0v3'],['purchase','Закупки','M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10']]){
  if(nav.querySelector('#silver-nav-'+tab)||!$('[data-fin-tab="'+tab+'"]'))continue;
  const b=button('',()=>{click('nav-finance');$('[data-fin-tab="'+tab+'"]')?.click()});
  const i=svg('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.6,'aria-hidden':'true'});i.append(svg('path',{d:icon}));b.append(i,el('span','',label));b.classList.add('asti-nav-extra');
  nav.insertBefore(b,nav.querySelector('.nav-footer'));extraNav.push([b,tab]);
 }
 function chartDraw(rows,start,end){
  chart.replaceChildren();if(!rows){chart.append(el('p','asti-empty','Финансовые данные недоступны'));return}
  const bins=Array.from({length:days},(_,i)=>({day:day(addDays(start,i)),value:0,count:0}));
  const map=new Map(bins.map(b=>[b.day,b]));
  for(const r of rows){const b=map.get(r.day);if(b&&r.kind==='sale'){b.value+=r.amount_minor;b.count++}}
  if(!bins.some(b=>b.count)){chart.append(el('p','asti-empty','За этот период нет записей о продажах'));return}
  const w=780,h=230,L=75,R=20,T=14,B=28;
  const hi=Math.max(100,...bins.map(b=>b.value)),lo=Math.min(0,...bins.map(b=>b.value));
  const x=i=>L+i*(w-L-R)/Math.max(1,bins.length-1),y=v=>T+(hi-v)/(hi-lo)*(h-T-B);
  const g=svg('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':'Выручка по дням из журнала'});
  const defs=svg('defs'),gradient=svg('linearGradient',{id:'asti-revenue-fill',x1:'0',x2:'0',y1:'0',y2:'1'});gradient.append(svg('stop',{offset:'0%','stop-color':'#858585','stop-opacity':'.32'}),svg('stop',{offset:'100%','stop-color':'#858585','stop-opacity':'0'}));defs.append(gradient);g.append(defs);
  for(let i=0;i<5;i++){const v=hi-(hi-lo)*i/4,yy=y(v);g.append(svg('line',{x1:L,x2:w-R,y1:yy,y2:yy,stroke:'#303030','stroke-dasharray':'3 5'}),svg('text',{x:L-9,y:yy+4,'text-anchor':'end',fill:'#999','font-size':11},new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1}).format(v/100)+' ₽'))}
  const line=bins.map((b,i)=>(i?'L':'M')+x(i)+' '+y(b.value)).join(' ');
  g.append(svg('path',{d:line+' L'+x(bins.length-1)+' '+y(0)+' L'+x(0)+' '+y(0)+' Z',fill:'url(#asti-revenue-fill)'}),svg('path',{d:line,fill:'none',stroke:'#c2c2c2','stroke-width':1.8,'stroke-linejoin':'round'}));
  const idxs=new Set([0,Math.round((days-1)/4),Math.round((days-1)/2),Math.round((days-1)*3/4),days-1]);
  bins.forEach((b,i)=>{if(idxs.has(i))g.append(svg('text',{x:x(i),y:h-5,fill:'#aaa','text-anchor':'middle','font-size':11},dateLabel(b.day)))});
  const guide=svg('line',{y1:T,y2:h-B,stroke:'#8a8a8a','stroke-dasharray':'3 3',visibility:'hidden'}),dot=svg('circle',{r:4,fill:'#eee',visibility:'hidden'});g.append(guide,dot);
  const detail=el('div','asti-chart-detail','Наведите на график или коснитесь дня');
  function select(i){const b=bins[i];guide.setAttribute('x1',x(i));guide.setAttribute('x2',x(i));guide.setAttribute('visibility','visible');dot.setAttribute('cx',x(i));dot.setAttribute('cy',y(b.value));dot.setAttribute('visibility','visible');detail.textContent=dateLabel(b.day)+' · '+(b.count?money(b.value):'Нет записей')}
  g.addEventListener('pointermove',e=>{const r=g.getBoundingClientRect();const pos=(e.clientX-r.left)*w/r.width;select(Math.max(0,Math.min(days-1,Math.round((pos-L)/(w-L-R)*(days-1)))))});
  g.addEventListener('pointerdown',e=>{const r=g.getBoundingClientRect();select(Math.max(0,Math.min(days-1,Math.round(((e.clientX-r.left)*w/r.width-L)/(w-L-R)*(days-1)))))});
  chart.append(g,detail);
 }
 const kinds={sale:'Продажа',purchase:'Закупка',shipping:'Доставка',expense:'Расход',contribution:'Вложение',repayment:'Возврат вложений',cogs:'Себестоимость'};
 function render(){
  const data=workspace.hidden?null:window.ASTILedgerView?.dashboardSnapshot?.();
  const ledger=Array.isArray(data?.ledger)?data.ledger:null,items=Array.isArray(data?.stock)?data.stock:null;
  const end=now(),start=addDays(end,1-days),prev=addDays(start,-days);
  const current=ledger?.filter(r=>r.day>=day(start)&&r.day<=day(end)),previous=ledger?.filter(r=>r.day>=day(prev)&&r.day<day(start));
  function setMetric(m,value,old,note){
   m.value.textContent=value===null?'—':money(value);m.note.className='asti-metric-note';
   if(value!==null&&old>0){const pct=(value-old)/old*100;m.note.textContent=(pct>0?'+':'')+pct.toLocaleString('ru-RU',{maximumFractionDigits:1})+'% к предыдущему периоду';if(pct)m.note.classList.add(pct>0?'asti-up':'asti-down')}
   else m.note.textContent=note;
  }
  setMetric(sales,current?.length?sum(current,'sale'):null,previous?.length?sum(previous,'sale'):null,current?.length?'За '+days+' дней':ledger?'Нет записей за период':'Данные недоступны');
  setMetric(net,current?.length?profit(current):null,previous?.length?profit(previous):null,current?.length?'По внесённым расходам и себестоимости':ledger?'Нет записей за период':'Данные недоступны');
  stock.value.textContent=items?String(items.reduce((a,r)=>a+r.stock,0))+' шт.':'—';stock.note.textContent=items?items.length+' карточек с остатком':'Данные недоступны';
  chartValue.textContent=sales.value.textContent;chartNote.textContent='За '+days+' дней · по журналу';
  chartDraw(ledger,start,end);
  for(const b of period.children)b.setAttribute('aria-pressed',String(Number(b.dataset.days)===days));
  inventoryBody.replaceChildren();ops.replaceChildren();
  if(items){
   const low=items.filter(r=>r.stock>0&&r.stock<=2).length,normal=items.filter(r=>r.stock>2).length,total=low+normal;
   const bar=el('div','asti-stock-bar');const a=el('span','asti-stock-normal'),b=el('span','asti-stock-low');a.style.width=(total?normal/total*100:0)+'%';b.style.width=(total?low/total*100:0)+'%';bar.append(a,b);
   inventoryBody.append(el('strong','asti-stock-total',total+' карточек'),bar);
   for(const [label,count] of [['Достаточный остаток',normal],['Заканчиваются (1–2 шт.)',low]]){const row=el('div','asti-data-row');row.append(el('span','',label),el('strong','',String(count)));inventoryBody.append(row)}
  }else inventoryBody.append(el('p','asti-empty','Данные склада недоступны'));
  if(ledger?.length){const recent=[...ledger].sort((a,b)=>b.day.localeCompare(a.day)).slice(0,5);for(const r of recent){const row=el('div','asti-data-row'),label=el('div');label.append(el('strong','',kinds[r.kind]||r.kind),el('small','',dateLabel(r.day)));row.append(label,el('strong','',money(r.amount_minor)));ops.append(row)}}
  else ops.append(el('p','asti-empty',ledger?'Журнал пока пуст':'Данные недоступны'));
  for(const [b,id] of shortcuts)b.disabled=!!document.getElementById(id)?.disabled;
  for(const [b,tab] of extraNav)b.setAttribute('aria-current',String(!$('#view-finance')?.hidden&&$('[data-fin-tab="'+tab+'"]')?.getAttribute('aria-pressed')==='true'));
 }
 let queued=false;
 const schedule=()=>{if(queued)return;queued=true;queueMicrotask(()=>{queued=false;render()})};
 const obs=new MutationObserver(schedule);
 for(const id of ['#stock-metrics','#ledger-metrics','#stock-status','#ledger-status','#ledger-rows']){const n=$(id);if(n)obs.observe(n,{childList:true,subtree:true,characterData:true})}
 for(const id of ['#workspace','#ledger-form','#view-finance','#view-overview']){const n=$(id);if(n)obs.observe(n,{attributes:true,attributeFilter:['hidden']})}
 for(const n of document.querySelectorAll('[data-fin-tab]'))obs.observe(n,{attributes:true,attributeFilter:['aria-pressed']});
 render();
})();
"""
css=r"""
/* ASTI_REFERENCE_V11 */
:root{--bg:#111;--panel:#191919;--surface:#202020;--line:#2c2c2c;--ink:#f2f2f2;--muted:#a0a0a0;--cream:#e9e9e9;--amber:#e9e9e9}
body{background:#111!important;color:#f2f2f2;font:14px/1.45 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important}
main{max-width:none!important}
#workspace .card,#workspace .inventory-item,#workspace .inventory-summary>div,#workspace .preorder-card{background:#191919!important;border:1px solid #252525!important;border-radius:14px!important;box-shadow:none!important}
#workspace .viewhead h2,#workspace h2,#workspace h3{font-family:inherit;letter-spacing:-.025em}
#workspace .view{gap:12px}
#workspace .viewhead{min-height:44px}
#workspace input:not([type=checkbox]):not([type=radio]),#workspace select,#workspace textarea{background:#151515!important;border-color:#333!important;border-radius:8px;color:#eee}
#workspace button:not(:disabled){transition:background .15s,border-color .15s}
#workspace button.primary,#workspace .viewhead>button,#workspace #ledger-submit,#workspace .finance-tabs button[aria-pressed=true],#workspace button.quick-chip[aria-pressed=true],#workspace .purchase-chips button[aria-pressed=true]{background:#e8e8e8!important;color:#111!important;border-color:#e8e8e8!important}
#workspace .finance-tabs button,#workspace .finance-actions button{border-radius:8px;background:#1d1d1d;border-color:#333}
#workspace .money-guide,#workspace .payment-box,#workspace .forecast-metric,#workspace .tariff-snapshot,#workspace .purchase-variant,#workspace .supply-card,#workspace .quick-sale-panel{background:#191919!important;border-color:#303030!important;color:#eee}
#workspace .money-guide strong,#workspace .forecast-metric strong,#workspace .supply-cost{color:#eee!important}
#workspace .nav{background:#0d0d0d!important;box-shadow:none!important}
#workspace .nav button{background:transparent;color:#aaa;border:0;border-radius:9px;font-weight:450}
#workspace .nav button[aria-current=true]{background:#222!important;color:#fff;box-shadow:none!important}
#workspace .nav button:hover{background:#191919;color:#fff}
#workspace .nav:after{display:none!important}
.asti-nav-search{margin:0 0 8px;max-width:none}
.asti-nav-search input{width:100%;font-size:12px;padding:9px}
.asti-dash-legacy[hidden]{display:none!important}
.asti-dash{display:grid;gap:14px;min-width:0}
.asti-dash-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.asti-dash-top h2{font-size:23px;margin:0;font-weight:600}
.asti-dash-top p{margin:3px 0 0;font-size:12px}
.asti-period{display:flex;gap:3px;padding:3px;background:#1a1a1a;border-radius:9px}
.asti-period button{font-size:12px;background:transparent;border:0;padding:7px 10px;color:#aaa;border-radius:7px;white-space:nowrap}
.asti-period button[aria-pressed=true]{background:#333;color:#fff}
.asti-dash-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.asti-dash-card{background:#191919;border:1px solid #222;border-radius:15px;padding:18px;min-width:0}
.asti-metric{display:grid;gap:8px;align-content:start}
.asti-metric-label{font-size:12px;color:#aaa}
.asti-metric-value{font-size:clamp(21px,2.4vw,32px);font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.04em;overflow-wrap:anywhere}
.asti-metric-note{font-size:11px;color:#a0a0a0}
.asti-metric-note.asti-up{color:#38b88a}.asti-metric-note.asti-down{color:#ed727c}
.asti-dash-card h3{font-size:14px;margin:0 0 8px;font-weight:550;color:#bcbcbc}
.asti-chart-head{display:flex;justify-content:space-between;align-items:start;gap:10px}
.asti-chart-value{font-size:27px;font-weight:650;letter-spacing:-.035em}
.asti-chart-note{font-size:11px}
.asti-chart-wrap{min-height:200px;display:grid;align-content:center;margin-top:8px}
.asti-chart-wrap svg{width:100%;height:auto;max-height:300px;display:block}
.asti-chart-detail{font-size:11px;color:#bbb;text-align:center;margin-top:5px}
.asti-dash-lower{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.asti-dash-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}
.asti-dash-panel-head h3{margin:0}
.asti-link-button{padding:5px 8px;border:0;background:#252525;color:#ccc;font-size:11px}
.asti-stock-total{font-size:25px;font-weight:600}
.asti-stock-bar{display:flex;gap:3px;height:7px;background:#292929;border-radius:5px;overflow:hidden;margin:12px 0}
.asti-stock-normal{background:#c9c9c9}.asti-stock-low{background:#666}
.asti-data-row{display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid #292929;padding:9px 0;font-size:12px}
.asti-data-row:last-child{border:0}.asti-data-row strong{font-weight:550}.asti-data-row small{display:block;font-size:10px}
.asti-empty{margin:14px 0;color:#999;font-size:12px;text-align:center}
.asti-quick-row{display:flex;flex-wrap:wrap;gap:7px}
.asti-quick-row button{font-size:12px;padding:8px 12px;border-radius:8px;background:#222}
@media(min-width:851px){
 main{padding:0 24px 32px 250px!important}
 header{min-height:58px!important;border-bottom:1px solid #272727!important}
 header .brand{position:fixed;left:20px;top:17px;width:210px;z-index:12;gap:9px}
 header .brandmark{font:650 22px/1 system-ui,sans-serif;letter-spacing:.13em}
 header .brand-divider,header .brand h1{display:none}
 header .tag{font-size:9px;letter-spacing:.08em}
 header .actions{margin-left:auto}
 #workspace{display:block!important}
 #workspace[hidden]{display:none!important}
 #workspace .nav{position:fixed!important;inset:0 auto 0 0;width:228px;min-height:0;padding:62px 13px 15px!important;border-right:1px solid #252525;display:flex;flex-direction:column;gap:5px;overflow-y:auto;z-index:10}
 #workspace .nav button{flex:none;padding:10px 12px;gap:10px;font-size:13px}
 #workspace .nav small{padding:8px 10px 3px}
 #workspace .nav-footer{margin-top:auto!important;padding:12px 10px 0}
 #workspace .views{max-width:1600px;margin:auto}
 #status{min-height:18px}
}
@media(max-width:850px){
 main{padding:0 10px calc(92px + env(safe-area-inset-bottom))!important}
 #workspace .nav{position:fixed!important;inset:auto 0 0!important;min-height:0!important;display:flex!important;gap:2px!important;padding:6px 3px calc(6px + env(safe-area-inset-bottom))!important;border-top:1px solid #292929}
 #workspace .nav button{flex:1;min-width:0;padding:7px 1px;font-size:10px}
 #workspace .nav button svg{width:17px;height:17px}
 .asti-nav-search{display:none}
 .asti-dash{gap:8px}.asti-dash-top h2{font-size:21px}
 .asti-dash-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 .asti-metric:last-child{grid-column:1/-1}
 .asti-dash-card{padding:11px;border-radius:12px}
 .asti-metric-value{font-size:22px}
 .asti-dash-lower{grid-template-columns:1fr;gap:8px}
 .asti-chart-wrap{min-height:125px}.asti-chart-value{font-size:23px}
 .asti-period button{font-size:10px;padding:7px 6px}
 .asti-dash-top p{font-size:10px}
}
"""
# The existing gallery, stock and purchase scripts remain unchanged.
updated=s.replace("</style>",css+"\n</style>",1).replace("</body>",'<script defer src="/asti-os-v2/js/asti-dashboard-v11.js?v=11"></script></body>',1)
if new_session!=old_session:
    updated,n=re.subn(r'(/asti-os-v2/js/asti-session-v3\.js)(?:\?[^"]*)?"',r'\1?v=dashboard11"',updated,count=1)
    assert n==1
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/"dashboard.js";p.write_text(js);subprocess.run(["node","--check",str(p)],check=True)
    p=Path(d)/"session.js";p.write_text(new_session);subprocess.run(["node","--check",str(p)],check=True)
backup=Path("/root")/("asti-before-reference-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir(mode=0o700)
shutil.copy2(html,backup/"finance.html")
shutil.copy2(session,backup/session.name)
if target.exists():shutil.copy2(target,backup/target.name)
def atomic(path,data,mode):
    with tempfile.NamedTemporaryFile(mode="w",dir=path.parent,delete=False) as f:
        f.write(data);name=f.name
    os.chmod(name,mode);os.replace(name,path)
atomic(target,js,0o644)
if new_session!=old_session:atomic(session,new_session,session.stat().st_mode & 0o777)
atomic(html,updated,html.stat().st_mode & 0o777)
print("ASTI REFERENCE V11 OK")
print("Backup:",backup)
print("JavaScript syntax checked; no database writes. Browser verification required.")
