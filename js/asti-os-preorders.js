'use strict';
(function(){
const $=s=>document.querySelector(s);
const stages={new:'Принят',ordered:'Заказан',transit:'В пути',arrived:'Прибыл',closed:'Выдан',cancelled:'Отменён'};
let rows=[],request=null,refresh=null,seq=0,busy=false,pending=null,tariffDoc=null,tariffsReady=false;
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
function minor(v,nullable=false){
 const s=String(v??'').trim().replace(',','.');
 if(!s&&nullable)return null;
 const m=s.match(/^(\d{1,9})(?:\.(\d{1,2}))?$/);
 if(!m)throw Error('amount');
 const n=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n>100000000000)throw Error('amount');return n;
}
function knownMinor(v){if(typeof v!=='number'||!Number.isFinite(v)||v<0)return null;const n=Math.round(v*100);return Number.isSafeInteger(n)&&n<=100000000000&&Math.abs(v*100-n)<0.0001?n:null}
function paid(d){const v=d?.asti_os?.paid_minor;return Number.isSafeInteger(v)&&v>=0&&v<=100000000000?v:null}
function total(d){if(d.currency!=='RUB'||d.unpricedItems>0)return null;return knownMinor(d.total)}
function balance(d){const a=total(d),b=paid(d);return a===null||b===null||b>a?null:a-b}
function stage(d){if(d.status==='closed'||d.status==='cancelled')return d.status;return Object.hasOwn(stages,d.asti_os?.stage)&&!['closed','cancelled'].includes(d.asti_os.stage)?d.asti_os.stage:'new'}
function money(n){return n===null?'Не указано':new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n/100)}
function itemsFromText(value){
 const result=[];let sum=0;
 for(const line of String(value||'').split(/\n/).map(x=>x.trim()).filter(Boolean)){
  const a=line.split('|').map(x=>x.trim());if(a.length!==5)throw Error('items');
  const [name,color,size,qty,unit]=a;
  if(!name||name.length>200||color.length>100||size.length>40||!/^[1-9]\d{0,3}$/.test(qty))throw Error('items');
  const n=minor(unit);if(n<=0)throw Error('items');
  const subtotal=n*Number(qty);sum+=subtotal;if(!Number.isSafeInteger(sum)||sum>100000000000)throw Error('total');
  result.push({name,color,size,qty:Number(qty),unitPriceRub:n/100,subtotalRub:subtotal/100,status:'pending'});
 }
 if(!result.length||result.length>100)throw Error('items');
 return {items:result,totalMinor:sum};
}
function safeLink(value){
 const raw=String(value??'').trim();if(!raw)return null;
 if(raw.length>2000)throw Error('link');
 const u=new URL(raw);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('link');return u.href;
}
function rateValue(value){
 const raw=String(value??'').trim().replace(',','.');
 if(!raw)return null;
 if(!/^\d{1,4}(?:\.\d{1,6})?$/.test(raw))throw Error('rate');
 const n=Number(raw);if(!Number.isFinite(n)||n<=0)throw Error('rate');return n;
}
function weightGrams(value){
 const raw=String(value??'').trim().replace(',','.');if(!raw)return null;
 if(!/^\d{1,4}(?:\.\d{1,3})?$/.test(raw))throw Error('weight');
 const g=Math.round(Number(raw)*1000);if(!Number.isSafeInteger(g)||g<=0||g>1000000)throw Error('weight');return g;
}
function totalWeight(items){
 if(!items.length||items.some(i=>!Number.isSafeInteger(i.weight_g)||i.weight_g<=0||!Number.isSafeInteger(i.qty)||i.qty<=0))return null;
 const n=items.reduce((a,i)=>a+i.weight_g*i.qty,0);return Number.isSafeInteger(n)?n:null;
}
function deliveryCalc(items,tariff){
 const weight=totalWeight(items);if(weight===null||!Number.isSafeInteger(tariff)||tariff<0)return null;
 const n=Math.round(weight*tariff/1000);return Number.isSafeInteger(n)&&n<=100000000000?n:null;
}
function weightText(g){return g===null?'Не указано':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3}).format(g/1000)+' кг'}
function detailedItems(values){
 if(!Array.isArray(values)||!values.length||values.length>100)throw Error('items');
 let totalMinor=0;
 const items=values.map(v=>{
  const name=String(v.name??'').trim(),type=String(v.type??'').trim(),color=String(v.color??'').trim(),size=String(v.size??'').trim(),qty=String(v.qty??'').trim();
  if(!name||name.length>200||type.length>100||color.length>100||size.length>40||!/^[1-9]\d{0,3}$/.test(qty))throw Error('items');
  const unit=minor(v.rub),cny=minor(v.cny,true),count=Number(qty);
  if(unit<=0)throw Error('price');
  const subtotal=unit*count;totalMinor+=subtotal;
  if(!Number.isSafeInteger(totalMinor)||totalMinor>100000000000)throw Error('total');
  return {name,type,color,size,qty:count,unitPriceRub:unit/100,subtotalRub:subtotal/100,sourcePriceCny:cny===null?null:cny/100,weight_g:weightGrams(v.weight),supplierUrl:safeLink(v.link),status:'pending'};
 });
 return {items,totalMinor};
}
function economics(d){
 const items=Array.isArray(d.items)?d.items:[],revenue=total(d);
 let yuan=0,complete=items.length>0;
 for(const i of items){
  const n=knownMinor(i.sourcePriceCny);
  if(n===null||!Number.isSafeInteger(i.qty)||i.qty<=0){complete=false;continue}
  yuan+=n*i.qty;if(!Number.isSafeInteger(yuan)||yuan>100000000000)complete=false;
 }
 const rate=d.asti_os?.rate_rub_cny,shipping=d.asti_os?.shipping_minor;
 const buy=complete&&typeof rate==='number'&&Number.isFinite(rate)&&rate>0?Math.round(yuan*rate):null;
 const tariff=d.asti_os?.shipping_per_kg_minor,weight=totalWeight(items);
 const calculated=deliveryCalc(items,tariff);
 const delivery=Number.isSafeInteger(shipping)&&shipping>=0?shipping:calculated;
 const cost=buy!==null&&delivery!==null?buy+delivery:null;
 const profit=revenue!==null&&cost!==null?revenue-cost:null;
 return {yuan:complete?yuan:null,buy,delivery,weight,calculated,tariff:Number.isSafeInteger(tariff)&&tariff>=0?tariff:null,cost,profit,margin:profit!==null&&revenue>0?100*profit/revenue:null};
}
function yuanMoney(n){return n===null?'Не указано':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n/100)+' ¥'}
function marginText(n){return n===null?'Не указано':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(n)+'%'}
function createData(values,id,now){
 const client=String(values.client||'').trim(),contact=String(values.contact||'').trim(),note=String(values.note||'').trim();
 if(!client||client.length>150||contact.length>200||note.length>1000)throw Error('client');
 const {items,totalMinor}=Array.isArray(values.items)?detailedItems(values.items):itemsFromText(values.items),received=minor(values.paid,true),rate=rateValue(values.rate),shipping=minor(values.shipping,true),tariff=minor(values.tariff,true);
 if(received!==null&&received>totalMinor)throw Error('overpaid');
 return {orderNumber:'OS-'+id.slice(0,8).toUpperCase(),date:now.slice(0,10),ts:Date.parse(now),client,currency:'RUB',items:items.map((i,n)=>({...i,id:id+'-'+(n+1)})),total:totalMinor/100,unpricedItems:0,status:'open',source:'asti-os',note,asti_os:{stage:'new',contact,paid_minor:received,rate_rub_cny:rate,shipping_minor:shipping,shipping_per_kg_minor:tariff}};
}
function patchData(d,next,receivedText,rateText,shippingText,costText){
 const current=stage(d);
 if(['closed','cancelled'].includes(current))throw Error('archived');
 if(!Object.hasOwn(stages,next))throw Error('stage');
 const received=minor(receivedText,true),amount=total(d),before=paid(d);
 if(received!==null&&(amount===null||received>amount))throw Error('amount');
 if(received!==null&&before!==null&&received<before)throw Error('payment_decrease');
 if(next==='closed'&&(amount===null||received===null||received!==amount))throw Error('unpaid');
 const meta={...(d.asti_os||{}),stage:next,paid_minor:received,
  ...(rateText===undefined?{}:{rate_rub_cny:rateValue(rateText)}),
  ...(shippingText===undefined?{}:{shipping_minor:minor(shippingText,true)})};
 if(next==='closed'){
  const override=minor(costText,true),calculated=economics({...d,asti_os:meta}).cost;
  const cost=override===null?calculated:override;
  if(cost===null)throw Error('cost');
  meta.cost_minor=cost;
 }
 return {...d,status:next==='closed'||next==='cancelled'?next:d.status||'open',asti_os:meta};
}
function paymentState(d){const a=total(d),b=paid(d);return a===null||b===null||b>a?'unknown':a===b?'paid':b===0?'unpaid':'partial'}
const paymentLabels={unknown:'Оплата не уточнена',paid:'Полностью оплачен',unpaid:'Не оплачен',partial:'Частично оплачен'};
function addPayment(d,amountText,now){
 const before=paid(d),due=balance(d),amount=minor(amountText);
 if(['closed','cancelled'].includes(stage(d))||before===null||due===null||amount<=0||amount>due)throw Error('payment');
 const log=Array.isArray(d.asti_os?.payments)?d.asti_os.payments:[];
 return {...d,asti_os:{...d.asti_os,paid_minor:before+amount,payments:[...log,{amount_minor:amount,date:now}]}};
}
function summarize(list){
 const active=list.filter(r=>!['closed','cancelled'].includes(stage(r.data)));
 return {active:active.length,transit:active.filter(r=>stage(r.data)==='transit').length,debt:active.reduce((a,r)=>a+(balance(r.data)??0),0),unknown:active.filter(r=>balance(r.data)===null).length,paid:active.reduce((a,r)=>a+(paid(r.data)??0),0),paidUnknown:active.filter(r=>paid(r.data)===null).length,owing:active.filter(r=>balance(r.data)>0).length};
}
function dashboardSnapshot(){return request?{...summarize(rows)}:null}
function financeForecast(list){
 const active=list.filter(r=>!['closed','cancelled'].includes(stage(r.data)));
 const stats=summarize(list);
 const fields={total:d=>total(d),buy:d=>economics(d).buy,shipping:d=>economics(d).delivery,cost:d=>economics(d).cost,profit:d=>economics(d).profit};
 const result={...stats};
 for(const [key,read] of Object.entries(fields)){
  let sum=0,unknown=0;
  for(const r of active){const n=read(r.data);if(n===null||!Number.isSafeInteger(n)){unknown++;continue}sum+=n}
  result[key]={sum,unknown};
 }
 return result;
}
function renderFinanceForecast(available){
 const root=$('#pre-finance-metrics'),status=$('#pre-finance-status');
 if(!root||!status)return;
 root.replaceChildren();
 if(!available){status.textContent='Данные предзаказов недоступны.';return}
 const a=financeForecast(rows);
 const entries=[['Активные заказы',String(a.active)],['Стоимость заказов',a.total],['Получено от клиентов',{sum:a.paid,unknown:a.paidUnknown}],['Осталось получить',{sum:a.debt,unknown:a.unknown}],['Закупка в рублях',a.buy],['Доставка',a.shipping],['Себестоимость',a.cost],['Ожидаемая валовая прибыль',a.profit]];
 for(const [label,value] of entries){const card=el('div',undefined,'forecast-metric');card.append(el('small',label),el('strong',typeof value==='string'?value:value.unknown?(label==='Ожидаемая валовая прибыль'?'—':'Известно: '+money(value.sum)):money(value.sum)));if(typeof value!=='string'&&value.unknown)card.append(el('small','Не уточнено заказов: '+value.unknown));root.append(card)}
 status.textContent=a.active?'Только активные предзаказы. Полученные суммы показаны отдельно от финансового журнала.':'Активных предзаказов нет.';
}
function field(parent,name,value,type='text'){const l=el('label',name),i=el('input');i.type=type;i.value=value??'';if(type==='number'){i.min='0';i.step='0.01'}l.append(i);parent.append(l);return i}
function render(){
 const out=$('#preorder-cards');out.replaceChildren();
 const q=$('#preorder-search').value.trim().toLocaleLowerCase('ru'),f=$('#preorder-filter').value;
 const stats=summarize(rows);
 renderFinanceForecast(Boolean(request));
 $('#pre-active').textContent=request?String(stats.active):'—';$('#pre-transit').textContent=request?String(stats.transit):'—';
 $('#pre-debt').textContent=request?(stats.unknown?'От '+money(stats.debt):money(stats.debt)):'—';
 if($('#pre-paid'))$('#pre-paid').textContent=request?(stats.paidUnknown?'От ':'')+money(stats.paid):'—';
 if($('#pre-owing'))$('#pre-owing').textContent=request?String(stats.owing):'—';
 $('#pre-unknown').textContent=stats.unknown?'Не уточнено оплат: '+stats.unknown:'Только активные заказы';
 for(const r of rows.filter(r=>{const d=r.data,s=stage(d);return (f==='all'||(f==='active'?!['closed','cancelled'].includes(s):f==='archive'?['closed','cancelled'].includes(s):s===f))&&( !['owing','paid','unknown','unpaid','partial'].includes($('#pre-payment-filter').value)||($('#pre-payment-filter').value==='owing'?balance(d)>0:paymentState(d)===$('#pre-payment-filter').value))&&[d.orderNumber,typeof d.client==='string'?d.client:'',...(Array.isArray(d.items)?d.items.map(x=>[x.name,x.type,x.color,x.size].filter(Boolean).join(' ')):[])].join(' ').toLocaleLowerCase('ru').includes(q)})){
  const d=r.data,s=stage(d),card=el('article',undefined,'preorder-card'),head=el('div',undefined,'preorder-head'),title=el('div');
  title.append(el('small',(d.orderNumber||r.id)+' · '+(d.date||'—')),el('h3',typeof d.client==='string'&&d.client?d.client:'Клиент не указан'));
  head.append(title,el('span',stages[s],'preorder-stage'));card.append(head);
  if(d.asti_os?.contact)card.append(el('p',String(d.asti_os.contact),'hint'));
  if(s!=='cancelled'){
   const a=total(d),b=paid(d),due=balance(d),state=paymentState(d),box=el('section',undefined,'payment-box'),title=el('div',undefined,'payment-heading');
   title.append(el('strong','Оплата клиента'),el('span',paymentLabels[state],'payment-state '+state));box.append(title);
   const nums=el('div',undefined,'payment-numbers');
   for(const [label,value,cls] of [['Сумма заказа',a,''],['Получено',b,'received'],['Осталось получить',due,'owed']]){const x=el('div',undefined,cls);x.append(el('small',label),el('strong',money(value)));nums.append(x)}box.append(nums);
   if(a!==null&&a>0&&due!==null){const bar=el('progress');bar.max=a;bar.value=b;bar.setAttribute('aria-label','Доля оплаченной суммы');box.append(bar,el('small',Math.round(b/a*100)+'% оплачено','hint'))}
   if(!['closed','cancelled'].includes(s)&&due!==null&&due>0){
    const detail=el('details',undefined,'payment-entry'),sum=el('summary','+ Принять оплату'),form=el('div',undefined,'preorder-edit');
    const input=field(form,'Полученная сумма, ₽','','number'),msg=el('p','','hint'),all=el('button','Весь остаток'),save=el('button','Записать оплату','primary');
    input.max=String(due/100);input.min='0.01';all.type=save.type='button';all.onclick=()=>{input.value=String(due/100)};save.disabled=busy;
    save.onclick=async()=>{if(busy||!request)return;let data;try{data=addPayment(d,input.value,new Date().toISOString())}catch{msg.textContent='Укажите сумму больше нуля и не больше остатка.';return}
     if(!window.confirm('Записать получение '+money(minor(input.value))+' от клиента?'))return;
     const ticket=seq;busy=true;save.disabled=true;msg.textContent='Сохраняем…';
     try{const q=new URLSearchParams({col:'eq.preorders',id:'eq.'+r.id,updated_at:'eq.'+r.updated_at});
      const result=await (await request('/rest/v1/fin_docs?'+q,'PATCH',{data,updated_at:new Date().toISOString()},undefined,{Prefer:'return=representation'})).json();
      if(ticket!==seq)return;if(!Array.isArray(result)||result.length!==1)throw Error('conflict');await reload();if(ticket===seq)$('#preorder-status').textContent='Оплата записана. Остаток пересчитан.';
     }catch{if(ticket===seq)msg.textContent='Запись не подтверждена. Обновите список перед повтором.'}
     finally{if(ticket===seq)busy=false}
    };form.append(all,save,msg);detail.append(sum,form);box.append(detail)
   }else if(state==='unknown'&&s!=='closed')box.append(el('small','Сначала укажите общую полученную сумму в разделе «Изменить статус и оплату».','hint'));
   const log=Array.isArray(d.asti_os?.payments)?d.asti_os.payments:[];
   if(log.length){const history=el('details',undefined,'payment-history');history.append(el('summary','История дополнительных оплат · '+log.length));for(const entry of log.slice().reverse()){history.append(el('p',new Date(entry.date).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' · '+money(entry.amount_minor)))}box.append(history)}
   card.append(box);
  }
  const econ=economics(d),items=el('div',undefined,'preorder-items-table'),table=el('table'),thead=el('thead'),hr=el('tr');
  for(const name of ['Товар / тип','Цвет / размер','Кол-во','Закупка / шт.','Продажа / шт.','Сумма, ₽'])hr.append(el('th',name));
  thead.append(hr);table.append(thead);const tbody=el('tbody');
  for(const i of Array.isArray(d.items)?d.items:[]){
   const tr=el('tr'),name=el('td'),variant=el('td');
   name.dataset.label='Товар';name.append(el('strong',String(i.name||'Товар')));
   if(i.type)name.append(el('small',String(i.type)));
   try{const url=safeLink(i.supplierUrl);if(url){const link=el('a','Ссылка ↗','preorder-link');link.href=url;link.target='_blank';link.rel='noopener noreferrer';name.append(link)}}catch{}
   variant.dataset.label='Цвет / размер';variant.append(el('span',String(i.color||'—')),el('small',String(i.size||'—')));if(Number.isSafeInteger(i.weight_g)&&i.weight_g>0)variant.append(el('small',weightText(i.weight_g)+' / шт.'));
   tr.append(name,variant);
   for(const [label,value] of [['Кол-во',i.qty!=null?String(i.qty):'—'],['Закупка / шт.',yuanMoney(knownMinor(i.sourcePriceCny))],['Продажа / шт.',money(knownMinor(i.unitPriceRub))],['Сумма',money(knownMinor(i.subtotalRub))]]){const td=el('td',value);td.dataset.label=label;tr.append(td)}
   tbody.append(tr)
  }
  table.append(tbody);items.append(table);card.append(items);
  const line=el('div',undefined,'preorder-order-totals');
  for(const [name,value] of [['Валовая прибыль',money(econ.profit)],['Маржа',marginText(econ.margin)]]){
   const x=el('div');x.append(el('small',name),el('strong',value));line.append(x)
  }card.append(line);
  const financial=el('details',undefined,'preorder-cost-detail'),summary=el('summary','Себестоимость и доставка'),costs=el('div',undefined,'preorder-economics');
  for(const [name,value] of [['Закупка, ¥',yuanMoney(econ.yuan)],['Закупка, ₽',money(econ.buy)],['Курс ¥',econ.buy===null?'Не указано':String(d.asti_os.rate_rub_cny)+' ₽'],['Общий вес',weightText(econ.weight)],['Тариф за кг',money(econ.tariff)],['Доставка',money(econ.delivery)],['Себестоимость',money(econ.cost)]]){const x=el('div');x.append(el('small',name),el('strong',value));costs.append(x)}
  financial.append(summary,costs);card.append(financial);
  if(d.note)card.append(el('p',String(d.note),'hint'));
  if(!['closed','cancelled'].includes(s)){
   const details=el('details'),summary=el('summary','Изменить статус и оплату'),form=el('div',undefined,'preorder-edit'),l=el('label','Этап заказа'),sel=el('select');
   for(const [k,v] of Object.entries(stages)){const o=el('option',v);o.value=k;sel.append(o)}sel.value=s;l.append(sel);form.append(l);
   const p=field(form,'Всего получено от клиента, ₽',paid(d)===null?'':paid(d)/100,'number'),rate=field(form,'Курс закупки, ₽ за 1 ¥',d.asti_os?.rate_rub_cny??'','number'),ship=field(form,'Фактическая доставка, ₽ (если отличается)',d.asti_os?.shipping_minor==null?'':d.asti_os.shipping_minor/100,'number'),knownCost=economics(d).cost,cost=field(form,'Себестоимость, ₽ (авторасчёт; можно исправить)',knownCost===null?'':(knownCost/100).toFixed(2),'number');rate.step='any';cost.min='0';cost.step='0.01';const msg=el('p','','hint'),btn=el('button','Сохранить','primary');btn.type='button';btn.disabled=busy;
   btn.addEventListener('click',async()=>{if(busy||!request)return;let data;try{data=patchData(d,sel.value,p.value,rate.value,ship.value,cost.value)}catch(e){msg.textContent=e.message==='cost'?'Для выдачи укажите себестоимость товара и доставки.':e.message==='payment_decrease'?'Нельзя уменьшить уже записанную оплату. Возврат оформляется отдельной операцией.':'Уточните оплату. Для выдачи заказ должен быть полностью оплачен.';return}
    if(sel.value==='cancelled'&&!window.confirm('Отменить предзаказ? Возврат денег нужно учесть отдельно.'))return;
    if(sel.value==='closed'&&!window.confirm('Подтвердить выдачу полностью оплаченного заказа?'))return;
    const ticket=seq;busy=true;btn.disabled=true;msg.textContent='Сохраняем…';
    try{const q=new URLSearchParams({col:'eq.preorders',id:'eq.'+r.id,updated_at:'eq.'+r.updated_at});
     const result=await (await request('/rest/v1/fin_docs?'+q,'PATCH',{data,updated_at:new Date().toISOString()},undefined,{Prefer:'return=representation'})).json();
     if(ticket!==seq)return;if(!Array.isArray(result)||result.length!==1)throw Error('conflict');await reload();if(ticket===seq)$('#preorder-status').textContent='Предзаказ сохранён.';
    }catch{if(ticket===seq){msg.textContent='Сохранение не подтверждено. Обновите данные перед повтором.';btn.disabled=false}}
    finally{if(ticket===seq)busy=false}
   });
   form.append(btn,msg);details.append(summary,form);card.append(details);
  }else card.append(el('small','Архивная запись · без изменений','hint'));
  out.append(card);
 }
 if(!out.children.length){const empty=el('div',undefined,'preorder-empty');empty.append(el('h3',request?'Нет заказов по выбранному фильтру':'Данные недоступны'),el('p',request?'Создайте предзаказ или выберите архив.':'Обновите данные и проверьте соединение.'));if(request){const button=el('button','+ Новый предзаказ','primary');button.type='button';button.addEventListener('click',openCreate);empty.append(button)}out.append(empty)}
}
async function reload(){
 const ticket=seq,all=[];let complete=false;
 for(let offset=0;offset<100000;offset+=200){const q=new URLSearchParams({select:'id,data,updated_at',col:'eq.preorders',order:'updated_at.desc,id.asc',limit:200,offset});
  const result=await (await request('/rest/v1/fin_docs?'+q)).json();if(ticket!==seq)return;
  if(!Array.isArray(result)||!result.every(r=>typeof r.id==='string'&&typeof r.updated_at==='string'&&r.data&&typeof r.data==='object'&&!Array.isArray(r.data)))throw Error('format');
  all.push(...result);if(result.length<200){complete=true;break}
 }
 if(!complete)throw Error('limit');if(ticket!==seq)return;rows=all;busy=false;render();
 if(refresh)await refresh(rows.map(r=>({id:r.id,status:r.data.status,currency:r.data.currency,total:r.data.total,order_number:r.data.orderNumber,order_date:r.data.date})));
}
function applyTariffs(){
 const form=$('#preorder-form'),d=tariffDoc?.data||{};
 form.elements.rate.value=d.rate_rub_cny??'';form.elements.tariff.value=Number.isSafeInteger(d.shipping_per_kg_minor)?String(d.shipping_per_kg_minor/100):'';
 $('#tariff-rate').value=form.elements.rate.value;$('#tariff-kg').value=form.elements.tariff.value;
 $('#tariff-save').disabled=!tariffsReady;
 updatePreview();
}
async function loadTariffs(){
 const ticket=seq;
 tariffsReady=false;$('#tariff-save').disabled=true;
 try{const data=await (await request('/rest/v1/fin_docs?col=eq.asti_os_settings&id=eq.tariffs&select=id,data,updated_at')).json();
 if(ticket!==seq)return;if(!Array.isArray(data)||data.length>1)throw Error('format');
 tariffDoc=data[0]||null;tariffsReady=true;applyTariffs();$('#tariff-status').textContent=tariffDoc?'Общие тарифы загружены.':'Укажите курс и цену доставки один раз.';
 }catch{if(ticket===seq){tariffDoc=null;applyTariffs();$('#tariff-status').textContent='Не удалось загрузить тарифы. Обновите страницу.'}}
}
async function saveTariffs(){
 if(!request||busy||!tariffsReady)return;
 let data;try{const rate=rateValue($('#tariff-rate').value),tariff=minor($('#tariff-kg').value);if(rate===null)throw Error('rate');data={rate_rub_cny:rate,shipping_per_kg_minor:tariff}}catch{$('#tariff-status').textContent='Укажите положительный курс и тариф в рублях за кг.';return}
 const ticket=seq,now=new Date().toISOString();busy=true;$('#tariff-save').disabled=true;
 try{let res;if(tariffDoc){const q=new URLSearchParams({col:'eq.asti_os_settings',id:'eq.tariffs',updated_at:'eq.'+tariffDoc.updated_at});res=await(await request('/rest/v1/fin_docs?'+q,'PATCH',{data,updated_at:now},undefined,{Prefer:'return=representation'})).json()}else{res=await(await request('/rest/v1/fin_docs?on_conflict=col,id','POST',{col:'asti_os_settings',id:'tariffs',data,updated_at:now},undefined,{Prefer:'resolution=ignore-duplicates,return=representation'})).json()}
 if(ticket!==seq)return;if(!Array.isArray(res)||res.length!==1)throw Error('conflict');tariffDoc=res[0];applyTariffs();$('#tariff-status').textContent='Тарифы сохранены для обоих партнёров. Старые заказы не пересчитаны.';
 }catch{if(ticket===seq){await loadTariffs();if(ticket===seq)$('#tariff-status').textContent='Сохранение не подтверждено. Проверьте загруженные значения.'}}
 finally{if(ticket===seq){busy=false;$('#tariff-save').disabled=!tariffsReady}}
}
async function load(req,onRefresh){
 const ticket=++seq;request=req;refresh=onRefresh;busy=false;$('#preorder-create').hidden=false;$('#preorder-new-button').disabled=false;
 try{await reload();if(ticket===seq)await loadTariffs();if(ticket===seq)$('#preorder-status').textContent='Общий журнал предзаказов ASTI.'}catch{if(ticket===seq){rows=[];request=null;render();$('#preorder-create').hidden=true;$('#preorder-new-button').disabled=true;$('#preorder-status').textContent='Не удалось загрузить предзаказы.'}}
}
function clear(){
 seq++;rows=[];request=refresh=pending=null;renderFinanceForecast(false);busy=false;tariffDoc=null;tariffsReady=false;$('#tariff-rate').value=$('#tariff-kg').value='';$('#tariff-save').disabled=true;$('#tariff-status').textContent='';
 $('#preorder-create').hidden=true;$('#preorder-create').open=false;$('#preorder-form').reset();resetItems();
 $('#preorder-create-status').textContent='';$('#preorder-cards').replaceChildren();$('#preorder-search').value='';$('#preorder-filter').value='active';$('#pre-payment-filter').value='all';$('#pre-paid').textContent=$('#pre-owing').textContent='—';$('#preorder-status').textContent='';
 $('#pre-active').textContent=$('#pre-transit').textContent=$('#pre-debt').textContent='—';$('#pre-unknown').textContent='';
}
let itemRows=[];
function itemValues(){return itemRows.map(row=>Object.fromEntries(Object.entries(row.fields).map(([k,f])=>[k,f.value.trim()])))}
function openCreate(){if(!request)return;const d=$('#preorder-create');d.open=true;d.scrollIntoView({block:'start',behavior:'smooth'});$('#preorder-form').elements.client.focus({preventScroll:true})}
function updatePreview(){
 for(const row of itemRows){try{const {totalMinor,items}=detailedItems([Object.fromEntries(Object.entries(row.fields).map(([k,f])=>[k,f.value.trim()]))]);const i=items[0],cny=knownMinor(i.sourcePriceCny);row.total.textContent=yuanMoney(cny===null?null:cny*i.qty)+' / '+money(totalMinor)}catch{row.total.textContent='—'}}
 const node=$('#preorder-preview'),form=$('#preorder-form');
 try{
  const {items,totalMinor}=detailedItems(itemValues()),received=minor(form.elements.paid.value,true);
  if(received!==null&&received>totalMinor)throw Error('overpaid');
  const d={currency:'RUB',total:totalMinor/100,items,asti_os:{rate_rub_cny:rateValue(form.elements.rate.value),shipping_minor:minor(form.elements.shipping.value,true),shipping_per_kg_minor:minor(form.elements.tariff.value,true)}},e=economics(d);
  node.replaceChildren();
  for(const [name,value] of [['Закупка, ¥',yuanMoney(e.yuan)],['Закупка, ₽',money(e.buy)],['Общий вес',weightText(e.weight)],['Доставка',money(e.delivery)],['Сумма заказа',money(totalMinor)],['Получено от клиента',money(received)],['Себестоимость',money(e.cost)],['Валовая прибыль',money(e.profit)],['Маржинальность',marginText(e.margin)],['К оплате',money(received===null?null:totalMinor-received)]]){
   const x=el('div');x.append(el('small',name),el('strong',value));node.append(x)
  }
 }catch{node.textContent='Заполните товары и цены, чтобы увидеть расчёт.'}
}
function addItem(copy=null){
 const root=$('#preorder-item-fields');if(itemRows.length>=100)return;
 const node=el('div',undefined,'preorder-item-fields'),fields={};
 const heading=el('div',undefined,'preorder-item-heading');heading.append(el('strong','Позиция '+(itemRows.length+1)));
 const remove=el('button','Убрать');remove.type='button';heading.append(remove);node.append(heading);
 const fieldsRoot=el('div',undefined,'preorder-item-grid');node.append(fieldsRoot);
 for(const [key,label,type,initial] of [['name','Название вещи','text',''],['type','Тип вещи','text',''],['link','Ссылка на товар','url',''],['color','Цвет','text',''],['size','Размер','text',''],['qty','Количество','number','1'],['weight','Вес одной вещи, кг','number',''],['cny','Закупка за шт., ¥','number',''],['rub','Продажа за шт., ₽','number','']]){
  const i=field(fieldsRoot,label,copy?.[key]??initial,type);if(key==='qty'){i.min='1';i.step='1'}if(key==='weight'){i.min='0.001';i.step='0.001';i.placeholder='Например, 0.6'}if(key==='rub')i.min='0.01';if(key==='link')i.parentNode.className='preorder-link-field';if(key==='type'){i.setAttribute('list','preorder-types');i.placeholder='Например, брюки'}if(key==='name')i.required=true;if(key==='rub')i.required=true;i.addEventListener('input',updatePreview);fields[key]=i;
 }
 const typeList=['Футболка','Поло','Лонгслив','Рубашка','Свитер','Зип-худи','Худи','Брюки','Джинсы','Шорты','Куртка','Бомбер','Пуховик','Обувь','Сумка','Ремень','Аксессуары','Другое'];
 function chips(key,values,title){
  const block=el('div',undefined,'preorder-choice'),line=el('div',undefined,'quick-chips');
  block.append(el('small',title),line);fields[key].parentNode.after(block);
  const buttons=[];
  function sync(){for(const [v,b] of buttons)b.setAttribute('aria-pressed',String(fields[key].value===v))}
  for(const v of values){const b=el('button',v,'quick-chip');b.type='button';b.onclick=()=>{fields[key].value=v;sync();updatePreview()};buttons.push([v,b]);line.append(b)}
  fields[key].addEventListener('input',sync);sync();
 }
 chips('type',typeList,'Быстрый выбор типа вещи');
 chips('color',['Чёрный','Белый','Серый','Коричневый','Синий','Зелёный','Бежевый'],'Цвет');
 chips('size',['XS','S','M','L','XL','XXL','ONE SIZE'],'Размер');
 fields.type.required=true;
 const counter=el('div',undefined,'quick-chips');
 for(const delta of [-1,1]){const b=el('button',delta===-1?'−':'+','quick-chip');b.type='button';b.onclick=()=>{fields.qty.value=String(Math.max(1,Math.min(9999,(Number(fields.qty.value)||1)+delta)));updatePreview()};counter.append(b)}
 fields.qty.parentNode.append(counter);
 const duplicate=el('button','+ Другой цвет / размер','quick-chip');duplicate.type='button';duplicate.onclick=()=>addItem({...Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value])),size:'',weight:'',qty:'1'});node.append(duplicate);
 const totalLabel=el('div',undefined,'preorder-line-total'),totalValue=el('strong','—');totalLabel.append(el('small','Итого за позицию'),totalValue);node.append(totalLabel);const row={node,fields,total:totalValue};remove.addEventListener('click',()=>{if(itemRows.length===1)return;itemRows=itemRows.filter(r=>r!==row);node.remove();itemRows.forEach((r,i)=>r.node.querySelector('.preorder-item-heading strong').textContent='Позиция '+(i+1));updatePreview()});itemRows.push(row);root.append(node);updatePreview();
}
function resetItems(){itemRows=[];$('#preorder-item-fields').replaceChildren();addItem()}
function setup(){
 $('#preorder-new-button').addEventListener('click',openCreate);$('#preorder-search').addEventListener('input',render);$('#preorder-filter').addEventListener('change',render);$('#pre-payment-filter').addEventListener('change',render);
 const form=$('#preorder-form');$('#tariff-save').addEventListener('click',saveTariffs);$('#preorder-add-item').addEventListener('click',()=>addItem());for(const key of ['paid','rate','shipping','tariff'])form.elements[key].addEventListener('input',updatePreview);resetItems();form.addEventListener('submit',async e=>{
  e.preventDefault();if(!request||busy)return;const ticket=seq,fields=form.elements,msg=$('#preorder-create-status');if(!tariffsReady||!tariffDoc){msg.textContent='Сначала сохраните общие тарифы доставки и курс юаня.';return}let data,id,now;
  try{id=pending?.id||crypto.randomUUID();now=pending?.now||new Date().toISOString();const values={};for(const k of ['client','contact','paid','note','rate','shipping','tariff'])values[k]=fields[k].value;values.items=itemValues();data=createData(values,id,now);if(pending&&JSON.stringify(data)!==JSON.stringify(pending.data))throw Error('pending')}
  catch{msg.textContent='Проверьте клиента, товары, количество, цены и оплату. Не меняйте данные неподтверждённой отправки.';return}
  pending={id,now,data};busy=true;fields.submit.disabled=true;msg.textContent='Сохраняем…';
  try{const result=await (await request('/rest/v1/fin_docs?on_conflict=col,id','POST',{col:'preorders',id,data,updated_at:now},undefined,{Prefer:'resolution=ignore-duplicates,return=representation'})).json();
   if(ticket!==seq)return;if(!Array.isArray(result))throw Error('result');if(result.length===0){const q=new URLSearchParams({col:'eq.preorders',id:'eq.'+id,select:'id'});const check=await (await request('/rest/v1/fin_docs?'+q)).json();if(!Array.isArray(check)||check.length!==1)throw Error('missing')}else if(result.length!==1||result[0].id!==id)throw Error('result');
   if(ticket!==seq)return;pending=null;form.reset();resetItems();applyTariffs();await reload();if(ticket===seq)msg.textContent='Предзаказ добавлен.';
  }catch{if(ticket===seq)msg.textContent='Не удалось подтвердить запись. Повторите с теми же данными, чтобы не создать дубль.'}
  finally{if(ticket===seq){busy=false;fields.submit.disabled=false}}
 });
}
if($('#preorder-form')?.elements)setup();
window.ASTIPreorders={load,clear,minor,itemsFromText,createData,patchData,summarize,balance,stage,detailedItems,economics,safeLink,rateValue,paymentState,addPayment,weightGrams,totalWeight,deliveryCalc,financeForecast,dashboardSnapshot};
})();
