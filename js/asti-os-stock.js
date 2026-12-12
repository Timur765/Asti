'use strict';
(function(){
const $=s=>document.querySelector(s);
let products=[];
const currency=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0});
function summarize(rows){return {cards:rows.length,units:rows.reduce((n,r)=>n+r.stock,0),low:rows.filter(r=>r.stock<=2).length}}
function render(){
 const s=summarize(products);
 $('#metrics').replaceChildren();
 for(const [label,value] of [['Карточек в наличии',s.cards],['Единиц товара',s.units],['Низкий остаток',s.low]]){
 const card=document.createElement('div'), t=document.createElement('small'),v=document.createElement('div');
 card.className='card';t.textContent=label;v.className='num';v.textContent=value;card.append(t,v);$('#metrics').append(card)}
 const q=$('#search').value.trim().toLocaleLowerCase('ru');const rows=products.filter(r=>r.name.toLocaleLowerCase('ru').includes(q));
 $('#rows').replaceChildren();$('#empty').hidden=rows.length!==0;
 for(const r of rows){const tr=document.createElement('tr');for(const v of [r.name,r.price===null?'—':currency.format(r.price),String(r.stock)]){const td=document.createElement('td');td.textContent=v;tr.append(td)}if(r.stock<=2)tr.lastChild.className='low';$('#rows').append(tr)}
}
async function load(){
 $('#refresh').disabled=true;$('#status').textContent='Загрузка…';
 try{
 const c=window.ASTI_CONFIG;if(!c?.SUPABASE_URL||!c?.SUPABASE_ANON_KEY)throw Error('missing config');
 const url=new URL('/rest/v1/products',c.SUPABASE_URL);
 url.search=new URLSearchParams({select:'id,name,price,stock',is_published:'eq.true',status:'eq.in_stock',stock:'gt.0',order:'id.asc'}).toString();
 const all=[];const pageSize=500;
 for(let offset=0;offset<100000;offset+=pageSize){
 const res=await fetch(url,{headers:{apikey:c.SUPABASE_ANON_KEY,Range:offset+'-'+(offset+pageSize-1),'Range-Unit':'items'},cache:'no-store'});
 if(!res.ok)throw Error('HTTP '+res.status);const rows=await res.json();
 if(!Array.isArray(rows)||!rows.every(r=>typeof r.name==='string'&&Number.isInteger(r.stock)&&r.stock>0&&(r.price===null||typeof r.price==='number')))throw Error('invalid response');
 all.push(...rows);if(rows.length<pageSize){products=all.sort((a,b)=>a.stock-b.stock||a.name.localeCompare(b.name,'ru'));render();$('#status').textContent='Обновлено: '+new Date().toLocaleString('ru-RU');return}
 }throw Error('limit');
 }catch(e){$('#status').textContent='Не удалось обновить склад. '+(products.length?'Показаны данные предыдущей загрузки.':'Данные недоступны.');}
 finally{$('#refresh').disabled=false}
}
$('#refresh').addEventListener('click',load);$('#search').addEventListener('input',render);load();
})();