'use strict';
(function(){
const $=s=>document.querySelector(s),cfg=window.ASTI_CONFIG;
let token=null,seq=0,busy=false;
const origin='https://vmxpylqftsjyzlavoqfj.supabase.co';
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
const labels={cancelled:'Отменён',closed:'Закрыт',unknown:'Не указан'};
function setStatus(s){$('#status').textContent=s}
function clear(){token=null;seq++;$('#workspace').hidden=true;$('#metrics').replaceChildren();$('#rows').replaceChildren();$('#logout').hidden=true;$('#refresh').hidden=true;$('#login').hidden=false}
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
 const headers={apikey:cfg.SUPABASE_ANON_KEY,...extra};
 if(auth)headers.Authorization='Bearer '+auth;
 if(body!==undefined)headers['Content-Type']='application/json';
 const res=await fetch(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});
 if(!res.ok){const e=Error('request');e.status=res.status;throw e}
 return res;
}
async function load(ticket){
 const allowed=await (await request('/rest/v1/rpc/is_fin_member','POST',{})).json();
 if(ticket!==seq)return;
 if(allowed!==true){clear();setStatus('Нет доступа к финансовой системе.');return}
 const q=new URLSearchParams({select:'id,status:data->>status,currency:data->>currency,total:data->total',col:'eq.preorders',order:'id.asc'});
 const all=[];let complete=false;
 for(let offset=0;offset<100000;offset+=200){
 const result=await (await request('/rest/v1/fin_docs?'+q+'&limit=200&offset='+offset)).json();
 if(ticket!==seq)return;
 if(!Array.isArray(result))throw Error('format');
 all.push(...result);if(result.length<200){complete=true;break}
 }
 if(!complete)throw Error('limit');
 render(all);$('#workspace').hidden=false;$('#login').hidden=true;$('#logout').hidden=false;$('#refresh').hidden=false;setStatus('Обновлено: '+new Date().toLocaleString('ru-RU'));
}
function lock(flag){busy=flag;$('#login').querySelector('button').disabled=flag;$('#refresh').disabled=flag}
$('#login').addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;lock(true);const ticket=++seq;const form=e.currentTarget;
 let password=form.elements.password.value;const email=form.elements.email.value.trim();form.elements.password.value='';
 try{setStatus('Проверяем доступ…');const res=await request('/auth/v1/token?grant_type=password','POST',{email,password},null);password='';const session=await res.json();if(ticket!==seq)return;if(typeof session.access_token!=='string')throw Error('session');token=session.access_token;await load(ticket)}
 catch(e){if(ticket===seq){clear();setStatus('Вход или загрузка не удались. Проверьте учётную запись и соединение.')}}finally{password='';lock(false)}
});
$('#refresh').addEventListener('click',async()=>{if(busy||!token)return;lock(true);const ticket=seq;try{await load(ticket)}catch(e){if(ticket===seq){clear();setStatus('Доступ или загрузка прерваны. Войдите снова.')}}finally{lock(false)}});
$('#logout').addEventListener('click',()=>{clear();setStatus('Вы вышли из локальной сессии ASTI OS.')});
window.addEventListener('pagehide',clear);
})();