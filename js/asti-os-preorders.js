'use strict';
(function(){
const $=s=>document.querySelector(s);
const stages={new:'Принят',ordered:'Заказан',transit:'В пути',arrived:'Прибыл',closed:'Выдан',cancelled:'Отменён'};
let rows=[],request=null,refresh=null,seq=0,busy=false,pending=null;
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
function createData(values,id,now){
 const client=String(values.client||'').trim(),contact=String(values.contact||'').trim(),note=String(values.note||'').trim();
 if(!client||client.length>150||contact.length>200||note.length>1000)throw Error('client');
 const {items,totalMinor}=itemsFromText(values.items),received=minor(values.paid,true);
 if(received!==null&&received>totalMinor)throw Error('overpaid');
 return {orderNumber:'OS-'+id.slice(0,8).toUpperCase(),date:now.slice(0,10),ts:Date.parse(now),client,currency:'RUB',items:items.map((i,n)=>({...i,id:id+'-'+(n+1)})),total:totalMinor/100,unpricedItems:0,status:'open',source:'asti-os',note,asti_os:{stage:'new',contact,paid_minor:received}};
}
function patchData(d,next,receivedText){
 const current=stage(d);
 if(['closed','cancelled'].includes(current))throw Error('archived');
 if(!Object.hasOwn(stages,next))throw Error('stage');
 const received=minor(receivedText,true),amount=total(d);
 if(received!==null&&(amount===null||received>amount))throw Error('amount');
 if(next==='closed'&&(amount===null||received===null||received!==amount))throw Error('unpaid');
 return {...d,status:next==='closed'||next==='cancelled'?next:d.status||'open',asti_os:{...(d.asti_os||{}),stage:next,paid_minor:received}};
}
function summarize(list){
 const active=list.filter(r=>!['closed','cancelled'].includes(stage(r.data)));
 return {active:active.length,transit:active.filter(r=>stage(r.data)==='transit').length,debt:active.reduce((a,r)=>a+(balance(r.data)??0),0),unknown:active.filter(r=>balance(r.data)===null).length};
}
function field(parent,name,value,type='text'){const l=el('label',name),i=el('input');i.type=type;i.value=value??'';if(type==='number'){i.min='0';i.step='0.01'}l.append(i);parent.append(l);return i}
function render(){
 const out=$('#preorder-cards');out.replaceChildren();
 const q=$('#preorder-search').value.trim().toLocaleLowerCase('ru'),f=$('#preorder-filter').value;
 const stats=summarize(rows);
 $('#pre-active').textContent=request?String(stats.active):'—';$('#pre-transit').textContent=request?String(stats.transit):'—';
 $('#pre-debt').textContent=request?(stats.unknown?'От '+money(stats.debt):money(stats.debt)):'—';
 $('#pre-unknown').textContent=stats.unknown?'Не уточнено оплат: '+stats.unknown:'Только активные заказы';
 for(const r of rows.filter(r=>{const d=r.data,s=stage(d);return (f==='all'||(f==='active'?!['closed','cancelled'].includes(s):f==='archive'?['closed','cancelled'].includes(s):s===f))&&[d.orderNumber,typeof d.client==='string'?d.client:'',...(Array.isArray(d.items)?d.items.map(x=>x.name):[])].join(' ').toLocaleLowerCase('ru').includes(q)})){
  const d=r.data,s=stage(d),card=el('article',undefined,'preorder-card'),head=el('div',undefined,'preorder-head'),title=el('div');
  title.append(el('small',(d.orderNumber||r.id)+' · '+(d.date||'—')),el('h3',typeof d.client==='string'&&d.client?d.client:'Клиент не указан'));
  head.append(title,el('span',stages[s],'preorder-stage'));card.append(head);
  if(d.asti_os?.contact)card.append(el('p',String(d.asti_os.contact),'hint'));
  const line=el('div',undefined,'preorder-money');
  for(const [name,n] of [['Сумма',total(d)],['Оплачено',paid(d)],['К оплате',s==='cancelled'?null:balance(d)]]){const x=el('div');x.append(el('small',name),el('strong',s==='cancelled'&&name==='К оплате'?'—':money(n)));line.append(x)}card.append(line);
  const items=el('div',undefined,'preorder-items');
  for(const i of Array.isArray(d.items)?d.items:[]){const x=el('div');x.append(el('strong',String(i.name||'Товар')),el('small',[i.color,i.size,i.qty!=null?i.qty+' шт.':'',knownMinor(i.unitPriceRub)!==null?money(knownMinor(i.unitPriceRub))+' / шт.':''].filter(Boolean).join(' · ')));items.append(x)}card.append(items);
  if(d.note)card.append(el('p',String(d.note),'hint'));
  if(!['closed','cancelled'].includes(s)){
   const details=el('details'),summary=el('summary','Изменить статус и оплату'),form=el('div',undefined,'preorder-edit'),l=el('label','Этап заказа'),sel=el('select');
   for(const [k,v] of Object.entries(stages)){const o=el('option',v);o.value=k;sel.append(o)}sel.value=s;l.append(sel);form.append(l);
   const p=field(form,'Всего получено от клиента, ₽',paid(d)===null?'':paid(d)/100,'number'),msg=el('p','','hint'),btn=el('button','Сохранить','primary');btn.type='button';btn.disabled=busy;
   btn.addEventListener('click',async()=>{if(busy||!request)return;let data;try{data=patchData(d,sel.value,p.value)}catch{msg.textContent='Уточните оплату. Для выдачи заказ должен быть полностью оплачен.';return}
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
 if(!out.children.length)out.append(el('p',request?'Нет заказов по выбранному фильтру.':'Данные недоступны.','hint'));
}
async function reload(){
 const ticket=seq,all=[];let complete=false;
 for(let offset=0;offset<100000;offset+=200){const q=new URLSearchParams({select:'id,data,updated_at',col:'eq.preorders',order:'updated_at.desc,id.asc',limit:200,offset});
  const result=await (await request('/rest/v1/fin_docs?'+q)).json();if(ticket!==seq)return;
  if(!Array.isArray(result)||!result.every(r=>typeof r.id==='string'&&typeof r.updated_at==='string'&&r.data&&typeof r.data==='object'&&!Array.isArray(r.data)))throw Error('format');
  all.push(...result);if(result.length<200){complete=true;break}
 }
 if(!complete)throw Error('limit');if(ticket!==seq)return;rows=all;busy=false;render();
 if(refresh)refresh(rows.map(r=>({id:r.id,status:r.data.status,currency:r.data.currency,total:r.data.total,order_number:r.data.orderNumber,order_date:r.data.date})));
}
async function load(req,onRefresh){
 const ticket=++seq;request=req;refresh=onRefresh;busy=false;$('#preorder-create').hidden=false;
 try{await reload();if(ticket===seq)$('#preorder-status').textContent='Общий журнал предзаказов ASTI.'}catch{if(ticket===seq){rows=[];request=null;render();$('#preorder-create').hidden=true;$('#preorder-status').textContent='Не удалось загрузить предзаказы.'}}
}
function clear(){
 seq++;rows=[];request=refresh=pending=null;busy=false;
 $('#preorder-create').hidden=true;$('#preorder-create').open=false;$('#preorder-form').reset();resetItems();
 $('#preorder-create-status').textContent='';$('#preorder-cards').replaceChildren();$('#preorder-search').value='';$('#preorder-filter').value='active';$('#preorder-status').textContent='';
 $('#pre-active').textContent=$('#pre-transit').textContent=$('#pre-debt').textContent='—';$('#pre-unknown').textContent='';
}
let itemRows=[];
function itemText(){
 return itemRows.map(row=>row.fields.map(f=>{const v=f.value.trim();if(/[|\r\n]/.test(v))throw Error('item_chars');return v}).join(' | ')).join('\n');
}
function updatePreview(){
 const node=$('#preorder-preview');try{const {totalMinor}=itemsFromText(itemText()),received=minor($('#preorder-form').elements.paid.value,true);if(received!==null&&received>totalMinor)throw Error('overpaid');node.textContent='Сумма: '+money(totalMinor)+' · К оплате: '+money(received===null?null:totalMinor-received)}catch{node.textContent='Заполните товары и цены, чтобы увидеть сумму.'}
}
function addItem(){
 const root=$('#preorder-item-fields');if(itemRows.length>=100)return;
 const node=el('div',undefined,'preorder-item-fields'),fields=[];
 for(const [label,type,initial] of [['Название','text',''],['Цвет','text',''],['Размер','text',''],['Кол-во','number','1'],['Цена, ₽','number','']]){
  const i=field(node,label,initial,type);if(label==='Кол-во'){i.min='1';i.step='1'}if(label==='Цена, ₽')i.min='0.01';i.addEventListener('input',updatePreview);fields.push(i)
 }
 const row={node,fields},remove=el('button','Убрать');remove.type='button';remove.addEventListener('click',()=>{if(itemRows.length===1)return;itemRows=itemRows.filter(r=>r!==row);node.remove();updatePreview()});node.append(remove);itemRows.push(row);root.append(node);updatePreview();
}
function resetItems(){itemRows=[];$('#preorder-item-fields').replaceChildren();addItem()}
function setup(){
 $('#preorder-search').addEventListener('input',render);$('#preorder-filter').addEventListener('change',render);
 const form=$('#preorder-form');$('#preorder-add-item').addEventListener('click',addItem);form.elements.paid.addEventListener('input',updatePreview);resetItems();form.addEventListener('submit',async e=>{
  e.preventDefault();if(!request||busy)return;const ticket=seq,fields=form.elements,msg=$('#preorder-create-status');let data,id,now;
  try{id=pending?.id||crypto.randomUUID();now=pending?.now||new Date().toISOString();const values={};for(const k of ['client','contact','paid','note'])values[k]=fields[k].value;values.items=itemText();data=createData(values,id,now);if(pending&&JSON.stringify(data)!==JSON.stringify(pending.data))throw Error('pending')}
  catch{msg.textContent='Проверьте клиента, товары, количество, цены и оплату. Не меняйте данные неподтверждённой отправки.';return}
  pending={id,now,data};busy=true;fields.submit.disabled=true;msg.textContent='Сохраняем…';
  try{const result=await (await request('/rest/v1/fin_docs?on_conflict=col,id','POST',{col:'preorders',id,data,updated_at:now},undefined,{Prefer:'resolution=ignore-duplicates,return=representation'})).json();
   if(ticket!==seq)return;if(!Array.isArray(result))throw Error('result');if(result.length===0){const q=new URLSearchParams({col:'eq.preorders',id:'eq.'+id,select:'id'});const check=await (await request('/rest/v1/fin_docs?'+q)).json();if(!Array.isArray(check)||check.length!==1)throw Error('missing')}else if(result.length!==1||result[0].id!==id)throw Error('result');
   if(ticket!==seq)return;pending=null;form.reset();resetItems();await reload();if(ticket===seq)msg.textContent='Предзаказ добавлен.';
  }catch{if(ticket===seq)msg.textContent='Не удалось подтвердить запись. Повторите с теми же данными, чтобы не создать дубль.'}
  finally{if(ticket===seq){busy=false;fields.submit.disabled=false}}
 });
}
if($('#preorder-form')?.elements)setup();
window.ASTIPreorders={load,clear,minor,itemsFromText,createData,patchData,summarize,balance,stage};
})();
