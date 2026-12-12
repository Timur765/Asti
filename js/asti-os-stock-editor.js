'use strict';
(function(){
const $=s=>document.querySelector(s);
let rows=[],canEdit=false,version=0,api=null,busy=false;
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
function variants(p){
 const c=Array.isArray(p.colors)?p.colors:[];
 const mapped=c.filter(x=>x&&x.stock_by_size&&typeof x.stock_by_size==='object'&&!Array.isArray(x.stock_by_size));
 if(mapped.length){
  if(mapped.length!==c.length)return null;
  const result=[];
  for(let i=0;i<c.length;i++){
   for(const [size,n] of Object.entries(c[i].stock_by_size)){
    if(!size||!validCount(n))return null;
    result.push({index:i,size,n,label:(c[i].name||'Цвет')+' · '+size});
   }
  }
  return result.length&&result.reduce((a,v)=>a+v.n,0)===p.stock?result:null;
 }
 if(c.length>1)return null;
 // Legacy card: multiple labels can be aliases of one physical size.
 if(p.sizes?.length>1&&!p.sizes.slice(1).every(s=>typeof s==='string'&&/^\(.+\)$/.test(s)))return null;
 return [{index:-1,size:null,n:p.stock,label:[c[0]?.name,...(p.sizes||[])].filter(Boolean).join(' · ')||'Общий остаток'}];
}
function change(p,v,delta){
 if(![-1,1].includes(delta)||!validCount(p.stock))throw Error('invalid');
 const a=variants(p),match=a?.find(x=>x.index===v.index&&x.size===v.size);
 if(!match||match.n!==v.n||match.n+delta<0||p.stock+delta<0||p.stock+delta>2147483647)throw Error('invalid');
 const result={stock:p.stock+delta,status:p.stock+delta===0?'out_of_stock':'in_stock'};
 if(v.index!==-1){
  const c=JSON.parse(JSON.stringify(p.colors));
  c[v.index].stock_by_size[v.size]=v.n+delta;
  result.colors=c;
 }
 return result;
}
function picture(p){
 const u=p.images?.[0]||p.colors?.[0]?.image;
 if(typeof u!=='string')return null;
 try{const a=new URL(u,location.origin);if(a.protocol==='https:'&&(a.origin===location.origin||a.hostname==='cdn.jsdelivr.net'||a.hostname==='vmxpylqftsjyzlavoqfj.supabase.co'))return a.href}catch{}
 return null;
}
function el(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n}
function render(){
 const out=$('#stock-editor-list');out.replaceChildren();
 const q=$('#stock-editor-search').value.trim().toLocaleLowerCase('ru'),filter=$('#stock-editor-filter').value;
 for(const p of rows.filter(p=>p.name.toLocaleLowerCase('ru').includes(q)&&(filter==='all'||(filter==='zero'?p.stock===0:filter==='low'?p.stock>0&&p.stock<=2:p.stock>0)))){
  const card=el('article',undefined,'inventory-item'),head=el('div',undefined,'inventory-head'),img=picture(p);
  if(img){const i=el('img');i.src=img;i.alt='';i.loading='lazy';i.referrerPolicy='no-referrer';head.append(i)}
  const title=el('div');title.append(el('strong',p.name),el('small',(p.price==null?'Цена не указана':new Intl.NumberFormat('ru-RU').format(p.price)+' ₽')+' · '+p.stock+' шт.'));head.append(title);card.append(head);
  const a=variants(p);
  if(!a){card.append(el('p','Нужно уточнить распределение по цветам и размерам.','hint'));out.append(card);continue}
  for(const v of a){
   const line=el('div',undefined,'inventory-variant'),label=el('span',v.label),minus=el('button','−'),count=el('strong',String(v.n)),plus=el('button','+');
   minus.type=plus.type='button';minus.disabled=busy||!canEdit||v.n===0;plus.disabled=busy||!canEdit;minus.setAttribute('aria-label','Убрать одну единицу: '+p.name+' '+v.label);plus.setAttribute('aria-label','Добавить одну единицу: '+p.name+' '+v.label);
   minus.addEventListener('click',()=>mutate(p,v,-1));plus.addEventListener('click',()=>mutate(p,v,1));
   const controls=el('div',undefined,'inventory-controls');controls.append(minus,count,plus);line.append(label,controls);card.append(line)
  }
  out.append(card)
 }
 if(!out.children.length)out.append(el('p','Нет товаров по выбранному фильтру.','hint'));
}
async function load(request,refresh){
 const ticket=++version;api={request,refresh};busy=true;canEdit=false;rows=[];render();
 $('#stock-editor-status').textContent='Загрузка склада…';
 try{
  const admin=await (await request('/rest/v1/rpc/is_admin','POST',{})).json();
  if(ticket!==version)return;
  canEdit=admin===true;
  const all=[];let complete=false;
  for(let offset=0;offset<100000;offset+=200){
   const q=new URLSearchParams({select:'id,name,price,stock,status,colors,sizes,images,updated_at',is_published:'eq.true',is_external:'eq.false',status:'in.(in_stock,out_of_stock)',order:'name.asc,id.asc',limit:200,offset});
   const batch=await (await request('/rest/v1/products?'+q)).json();
   if(ticket!==version)return;
   if(!Array.isArray(batch)||!batch.every(p=>typeof p.id==='string'&&typeof p.name==='string'&&typeof p.updated_at==='string'&&validCount(p.stock)))throw Error('format');
   all.push(...batch);if(batch.length<200){complete=true;break}
  }
  if(!complete)throw Error('limit');rows=all;
  $('#stock-editor-status').textContent=canEdit?'Изменения сохраняются в каталоге ASTI Shop.':'Просмотр: для изменения остатков нужны права администратора магазина.';
 }catch(e){if(ticket===version){rows=[];canEdit=false;$('#stock-editor-status').textContent='Не удалось загрузить склад. Обновите страницу.'}}
 finally{if(ticket===version){busy=false;render()}}
}
async function mutate(p,v,delta){
 if(busy||!canEdit||!api)return;
 const ticket=version,session=api;busy=true;render();
 let message='';
 try{
  const patch=change(p,v,delta);
  const q=new URLSearchParams({id:'eq.'+p.id,updated_at:'eq.'+p.updated_at,stock:'eq.'+p.stock,is_published:'eq.true',is_external:'eq.false',status:'eq.'+p.status});
  const result=await (await session.request('/rest/v1/products?'+q,'PATCH',patch,undefined,{Prefer:'return=representation'})).json();
  if(ticket!==version)return;
  if(!Array.isArray(result)||result.length!==1)throw Error('conflict');
  message='Сохранено в каталоге: '+p.name+' · '+result[0].stock+' шт.';
 }catch(e){if(ticket===version)message='Изменение не подтверждено. Остатки обновлены из базы; проверьте число перед повтором.'}
 if(ticket!==version)return;
 await load(session.request,session.refresh);
 if(api!==session&&version!==ticket+1)return;
 await session.refresh();
 if(version===ticket+1)$('#stock-editor-status').textContent=message;
}
function clear(){version++;rows=[];api=null;busy=false;canEdit=false;$('#stock-editor-list').replaceChildren();$('#stock-editor-status').textContent='';$('#stock-editor-search').value='';}
$('#stock-editor-search').addEventListener('input',render);
$('#stock-editor-filter').addEventListener('change',render);
window.ASTIStockEditor={load,clear,variants,change};
})();
