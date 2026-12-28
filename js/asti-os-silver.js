'use strict';
(function(){
const $=s=>document.querySelector(s),ns='http://www.w3.org/2000/svg';
if(!$('#silver-chart'))return;
let days=30;
function aggregate(rows,count,today){
 const map=new Map();
 for(let i=count-1;i>=0;i--){const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-i);const day=d.toISOString().slice(0,10);map.set(day,{day,sale:0,purchase:0,records:0})}
 for(const r of rows){const a=map.get(r.day);if(!a||!['sale','preorder_sale','purchase'].includes(r.kind))continue;if(r.kind==='sale'||r.kind==='preorder_sale')a.sale+=r.amount_minor/100;else a.purchase+=r.amount_minor/100;a.records++}
 return [...map.values()];
}
function dateNow(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day}
const money=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n);
function node(tag,text){const e=document.createElement(tag);if(text!=null)e.textContent=text;return e}
function svg(tag,attrs={},text){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;return e}
function drawChart(rows){
 const root=$('#silver-chart'),note=$('#silver-chart-note');root.replaceChildren();
 if(!rows){root.append(node('p','Финансовые данные недоступны'));note.textContent='Обновите данные.';return}
 const a=aggregate(rows,days,dateNow());
 if(!a.some(x=>x.records)){root.append(node('p','За выбранный период нет записей продаж и закупок'));note.textContent='Отсутствие записей не означает отсутствие операций.';return}
 const w=700,h=180,L=68,R=12,T=10,B=25,cw=w-L-R,ch=h-T-B;
 const max=Math.max(1,...a.flatMap(x=>[x.sale,x.purchase])),min=Math.min(0,...a.flatMap(x=>[x.sale,x.purchase]));
 const y=v=>T+(max-v)/(max-min)*ch,x=i=>L+(i+.5)*cw/a.length;
 const g=svg('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':'Выручка и закупки по дням из финансового журнала'});
 for(let i=0;i<=4;i++){const value=max-(max-min)*i/4,yy=y(value);g.append(svg('line',{x1:L,x2:w-R,y1:yy,y2:yy,stroke:'#383838','stroke-dasharray':'2 4'}),svg('text',{x:L-6,y:yy+3,fill:'#aaa','text-anchor':'end','font-size':10},new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1}).format(value)+' ₽'))}
 const bw=Math.min(17,cw/a.length*.35);
 for(let i=0;i<a.length;i++){const d=a[i];if(d.records){for(const [k,color,offset] of [['sale','#dedede',-bw],['purchase','#737373',0]]){const v=d[k];if(!v)continue;const bar=svg('rect',{x:x(i)+offset,y:Math.min(y(v),y(0)),width:bw-1,height:Math.max(1,Math.abs(y(v)-y(0))),fill:color});bar.append(svg('title',{},d.day+' · '+(k==='sale'?'Продажи: ':'Закупки: ')+money(v)));g.append(bar)}}
 if(i===0||i===a.length-1||i%Math.max(1,Math.floor(a.length/5))===0)g.append(svg('text',{x:x(i),y:h-5,fill:'#aaa','text-anchor':'middle','font-size':10},d.day.slice(8)+'.'+d.day.slice(5,7)))}
 root.append(g);note.textContent='За '+days+' дней · только внесённые операции; пропуски означают отсутствие записей.';
}
function refresh(){
 const d=window.ASTILedgerView?.dashboardSnapshot?.();
 const rows=d?.ledger??null;
 const sum=k=>rows?.reduce((a,r)=>a+(r.kind===k?r.amount_minor:0),0)/100;
 $('#silver-purchase').textContent=rows?.length?money(sum('purchase')):'—';
 $('#silver-gross').textContent=rows?.length?money(sum('sale')+sum('preorder_sale')-sum('cogs')):'—';
 drawChart(rows);
 const root=$('#silver-stock-rows');root.replaceChildren();
 if(!d?.stock){const tr=node('tr'),td=node('td','Склад недоступен');td.colSpan=3;tr.append(td);root.append(tr);return}
 for(const r of d.stock){const tr=node('tr');tr.append(node('td',r.name),node('td',r.price===null?'—':money(r.price)),node('td',r.stock+' шт.'));root.append(tr)}
 if(!d.stock.length){const tr=node('tr'),td=node('td','Нет товаров в наличии');td.colSpan=3;tr.append(td);root.append(tr)}
}
for(const button of document.querySelectorAll('[data-silver-days]'))button.addEventListener('click',()=>{days=Number(button.dataset.silverDays);for(const b of document.querySelectorAll('[data-silver-days]'))b.setAttribute('aria-pressed',String(b===button));refresh()});
$('#silver-open-stock').addEventListener('click',()=>$('#open-stock').click());
$('#silver-nav-sale')?.addEventListener('click',()=>$('#quick-sale').click());
$('#silver-nav-purchase')?.addEventListener('click',()=>$('#quick-purchase').click());
const observer=new MutationObserver(refresh);
for(const id of ['#stock-metrics','#ledger-metrics','#stock-status'])observer.observe($(id),{childList:true,subtree:true,characterData:true});
for(const id of ['#workspace','#ledger-form'])observer.observe($(id),{attributes:true,attributeFilter:['hidden']});
refresh();
})();