'use strict';
(function(){
const $=s=>document.querySelector(s);
const names=['overview','stock','finance'];
const kindNames={sale:'sale',expense:'expense',purchase:'purchase',contribution:'contribution'};
let current='overview';
function show(name){
 if(!names.includes(name)||$('#workspace').hidden)return;
 current=name;
 for(const n of names){$('#view-'+n).hidden=n!==name;$('#nav-'+n).setAttribute('aria-current',String(n===name))}
 window.scrollTo(0,0);
}
function metric(root,index){
 const node=$(root).children[index];
 return node?.querySelector('.num')?.textContent||'—';
}
function sync(){
 const authorized=!$('#workspace').hidden;
 const stockOK=authorized&&$('#stock-status').textContent==='Актуальные опубликованные остатки';
 const ledgerOK=authorized&&!$('#ledger-form').hidden;
 const hasRows=ledgerOK&&$('#ledger-rows').children.length>0;
 for(const [id,index] of [['cards',0],['units',1],['low-count',2]])$('#overview-'+id).textContent=stockOK?metric('#stock-metrics',index):'—';
 for(const [id,index] of [['profit',8],['sales',4],['cash',9]])$('#overview-'+id).textContent=hasRows?metric('#ledger-metrics',index):'—';
 $('#overview-fin-note').textContent=!ledgerOK?'Финансовые данные недоступны':!hasRows?'Журнал пока пуст':'По внесённым операциям; проверьте полноту себестоимости и расходов.';
 $('#overview-stock-note').textContent=stockOK?'Текущие опубликованные остатки':'Не удалось получить остатки';
 const out=$('#overview-low');out.replaceChildren();
 // Use unfiltered restock data; target is always at least two, so stock=2
 // may be absent when target is 2. Maintain source table independent of search.
 if(stockOK){
 const items=Array.from($('#restock-rows').children).filter(tr=>Number(tr.children[1]?.textContent)<=2);
 for(const row of items.slice(0,5)){const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('span');a.textContent=row.children[0].textContent;b.textContent=row.children[1].textContent+' шт.';li.append(a,b);out.append(li)}
 if(!items.length){const li=document.createElement('li');li.textContent='Откройте склад, чтобы проверить позиции.';out.append(li)}
 }
 for(const k of Object.keys(kindNames))$('#quick-'+k).disabled=!ledgerOK;
 $('#stock-purchase').disabled=!ledgerOK;
 if(!authorized){
 current='overview';
 for(const n of names){$('#view-'+n).hidden=n!=='overview';$('#nav-'+n).setAttribute('aria-current',String(n==='overview'))}
 $('#overview-stock-note').textContent='';$('#overview-fin-note').textContent='';out.replaceChildren();
 }
}
for(const n of names)$('#nav-'+n).addEventListener('click',()=>show(n));
$('#open-stock').addEventListener('click',()=>show('stock'));
function quick(kind){
 if($('#ledger-form').hidden||$('#workspace').hidden)return;
 show('finance');$('#ledger-kind').value=kind;$('#ledger-kind').dispatchEvent(new Event('change'));
 $('#ledger-form').scrollIntoView({block:'center'});$('#ledger-form').elements.amount.focus({preventScroll:true});
}
for(const k of Object.keys(kindNames))$('#quick-'+k).addEventListener('click',()=>quick(k));
$('#stock-purchase').addEventListener('click',()=>quick('purchase'));
const observer=new MutationObserver(sync);
for(const id of ['#stock-metrics','#ledger-metrics','#ledger-rows','#restock-rows','#stock-status'])observer.observe($(id),{childList:true,subtree:true,characterData:true});
for(const id of ['#workspace','#ledger-form'])observer.observe($(id),{attributes:true,attributeFilter:['hidden']});
sync();
})();
