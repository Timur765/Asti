'use strict';
(function(){
const $=s=>document.querySelector(s);
const names=['overview','stock','preorders','finance'];
const kindNames={sale:'sale',expense:'expense',purchase:'purchase',contribution:'contribution',shipping:'shipping'};
const tabs=['all','sale','purchase','expense','partners','analytics'];
const tabNames={all:'Общий финансовый журнал',sale:'Операции продаж',purchase:'Закупки и доставка',expense:'Расходы',partners:'Вложения и возвраты'};
const tabHints={all:'Выберите тип операции или отдельный раздел.',sale:'Выбирайте товар в форме продажи выше. Запись вручную — только для продаж вне склада, без списания товара.',purchase:'Введите количество и цену в юанях, проверьте расчёт и запишите фактическую оплату. Поступление на склад — отдельно.',expense:'Записывайте фактические расходы бизнеса, без повторного учёта закупок и доставки.',partners:'Выберите партнёра и тип операции: вложение или возврат.'};
let finTab='all';
let current='overview',lowItems=[];
window.addEventListener('asti-stock',e=>{lowItems=Array.isArray(e.detail)?e.detail:[];sync()});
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
 const hasRows=ledgerOK&&(window.ASTILedgerView?.hasRows?.()??($('#ledger-rows').children.length>0));
 for(const [id,index] of [['cards',0],['units',1],['low-count',2]])$('#overview-'+id).textContent=stockOK?metric('#stock-metrics',index):'—';
 for(const [id,index] of [['profit',8],['sales',4],['cash',9],['contributions',13]])$('#overview-'+id).textContent=ledgerOK?metric('#ledger-metrics',index):'—';
 const preorder=authorized?window.ASTIPreorders?.dashboardSnapshot?.():null;
 $('#overview-debt').textContent=preorder?(preorder.unknown?'Известно: ':'')+new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(preorder.debt/100):'—';
 $('#overview-debt-note').textContent=!preorder?'Данные заказов недоступны':preorder.unknown?'Не удалось рассчитать остаток по '+preorder.unknown+' заказам; они не включены в сумму':preorder.owing+' заказов с остатком к оплате';
 const baseFinanceNote=!ledgerOK?'Финансовые данные недоступны':!hasRows?'Журнал пока пуст':'По внесённым операциям; проверьте полноту себестоимости и расходов.';
 const syncState=window.ASTILedgerView?.preorderFinanceSync?.()||'unknown';
 const syncNote=syncState==='missing'?'Синхронизация ручных предзаказов ASTI OS не установлена: оплаты и выдачи не отражаются в деньгах и прибыли журнала.':syncState==='incomplete'?'Синхронизация ручных предзаказов ASTI OS настроена не полностью.':syncState==='rpc-error'?'Не удалось сверить ранее полученные оплаты ручных предзаказов ASTI OS.':syncState==='unknown'?'Не удалось проверить синхронизацию ручных предзаказов ASTI OS.':'';
 $('#overview-fin-note').textContent=[baseFinanceNote,syncNote].filter(Boolean).join(' ');
 $('#overview-stock-note').textContent=stockOK?'Текущие опубликованные остатки':'Не удалось получить остатки';
 const out=$('#overview-low');out.replaceChildren();
 if(stockOK){
 for(const row of lowItems){const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('span');a.textContent=row.name;b.textContent=row.stock+' шт.';li.append(a,b);out.append(li)}
 if(!lowItems.length){const li=document.createElement('li');li.textContent='Нет позиций с остатком 1–2 шт.';out.append(li)}
 }
 for(const k of Object.keys(kindNames))$('#quick-'+k).disabled=!ledgerOK;
 $('#stock-purchase').disabled=!ledgerOK;
 $('#quick-preorder').disabled=!authorized||$('#preorder-new-button').disabled;
 $('#finance-sell-stock').disabled=!authorized;
 if(!authorized){
 current='overview';if(finTab!=='all')setFinanceTab('all');
 for(const n of names){$('#view-'+n).hidden=n!=='overview';$('#nav-'+n).setAttribute('aria-current',String(n==='overview'))}
 $('#overview-stock-note').textContent='';$('#overview-fin-note').textContent='';out.replaceChildren();
 }
}
for(const n of names)$('#nav-'+n).addEventListener('click',()=>show(n));
$('#open-stock').addEventListener('click',()=>show('stock'));
function setFinanceTab(tab){
 if(!tabs.includes(tab))return;finTab=tab;
 for(const t of tabs)$('[data-fin-tab="'+t+'"]')?.setAttribute('aria-pressed',String(t===tab));
 $('#finance-money').hidden=tab!=='all';$('#finance-supplies').hidden=tab!=='purchase';$('#finance-forecast').hidden=tab!=='all';
 $('#finance-sales').hidden=tab!=='sale';
 $('#finance-journal').hidden=tab==='analytics';
 $('#finance-export').hidden=tab!=='all';
 $('#finance-analytics').hidden=tab!=='analytics';
 $('#finance-journal').setAttribute('data-mode',tab);$('#finance-journal').setAttribute('data-entry','closed');
 $('#finance-journal-title').textContent=tabNames[tab]||'Финансы';
 $('#finance-operation-hint').textContent=tabHints[tab]||'';
 const actions=$('#finance-actions');actions.hidden=!['purchase','partners','expense','sale'].includes(tab);
 if(actions.replaceChildren&&document.createElement){
  actions.replaceChildren();
  const options=tab==='purchase'?[['purchase','+ Закупка'],['shipping','+ Доставка']]:tab==='partners'?[['contribution','+ Вложение'],['repayment','Возврат']]:tab==='expense'?[['expense','+ Расход']]:tab==='sale'?[['sale','Продажа вне склада'],['cogs','Себестоимость вне склада']]:[];
  for(const [kind,label] of options){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>pick(kind,true));actions.append(b)}
 }
 window.ASTILedgerView?.setTab(tab);
}
function pick(kind,focus){
 if($('#ledger-form').hidden||$('#workspace').hidden)return;
 $('#ledger-kind').value=kind;$('#ledger-kind').dispatchEvent(new Event('change'));
 if(focus){$('#finance-journal').setAttribute('data-entry','open');$('#ledger-form').scrollIntoView({block:'center'});$('#ledger-form').elements.amount.focus({preventScroll:true})}
}
function quick(kind){
 if($('#ledger-form').hidden||$('#workspace').hidden)return;
 show('finance');setFinanceTab(kind==='contribution'||kind==='repayment'?'partners':kind==='shipping'?'purchase':kind);
 pick(kind,kind!=='sale');if(kind==='sale')window.ASTIStockEditor?.openQuickSale?.();
}
for(const t of tabs)$('[data-fin-tab="'+t+'"]')?.addEventListener('click',()=>{
 if($('#workspace').hidden)return;setFinanceTab(t);
 const defaults={sale:'sale',purchase:'purchase',expense:'expense',partners:'contribution'};
 if(defaults[t])pick(defaults[t],false);if(t==='sale')window.ASTIStockEditor?.openQuickSale?.();
});
$('#finance-sell-stock').addEventListener('click',()=>window.ASTIStockEditor?.openQuickSale?.());
$('#quick-preorder').addEventListener('click',()=>{show('preorders');$('#preorder-new-button').click?.()});
for(const k of Object.keys(kindNames))$('#quick-'+k).addEventListener('click',()=>quick(k));
$('#stock-purchase').addEventListener('click',()=>quick('purchase'));
const observer=new MutationObserver(sync);
for(const id of ['#stock-metrics','#ledger-metrics','#ledger-rows','#restock-rows','#stock-status','#preorder-status','#preorder-cards','#pre-finance-metrics'])observer.observe($(id),{childList:true,subtree:true,characterData:true});
for(const id of ['#workspace','#ledger-form','#preorder-new-button'])observer.observe($(id),{attributes:true,attributeFilter:['hidden','disabled']});
setFinanceTab('all');sync();
})();
