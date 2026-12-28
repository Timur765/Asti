'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function harness(p,fetcher,sessionStorage=undefined){
 const nodes=new Map();
 function el(){return {hidden:false,disabled:false,value:'',textContent:'',children:[],handlers:{},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},get lastChild(){return this.children.at(-1)},addEventListener(n,f){this.handlers[n]=f},querySelector(){return this.button??=el()}}}
 const $=s=>{if(!nodes.has(s))nodes.set(s,el());return nodes.get(s)};
 const document={querySelector:$,createElement:el,addEventListener(){}};
 const window={ASTI_CONFIG:{SUPABASE_URL:'https://vmxpylqftsjyzlavoqfj.supabase.co',SUPABASE_ANON_KEY:'test-public-key'},addEventListener(){}};
 const ctx={document,window,URL,URLSearchParams,sessionStorage,fetch:fetcher,Intl,Date,console,crypto:{randomUUID:()=>'00000000-0000-4000-8000-000000000001'},localStorage:{getItem(){return null},setItem(){}}};
 vm.runInNewContext(read(p),ctx);
 return $;
}
const response=(data,ok=true)=>({ok,status:ok?200:403,json:async()=>data});
const settle=()=>new Promise(r=>setImmediate(r));
test('stock renders real response, search and low stock',async()=>{
 const $=harness('js/asti-os-stock.js',async(url,options)=>{
 assert.equal(options.headers.apikey,'test-public-key');assert.equal(url.searchParams.get('is_published'),'eq.true');
 return response([{name:'Брюки',stock:1,price:2500},{name:'Куртка',stock:4,price:5000}])});
 await settle();
 assert.equal($('#metrics').children[1].children[1].textContent,5);
 assert.equal($('#rows').children.length,2);
 assert.equal($('#rows').children[0].lastChild.className,'low');
 $('#search').value='курт';$('#search').handlers.input();
 assert.equal($('#rows').children.length,1);
});
test('stock failure does not display successful update',async()=>{
 const $=harness('js/asti-os-stock.js',async()=>{throw Error('offline')});
 await settle();assert.match($('#status').textContent,/Не удалось/);assert.equal($('#refresh').disabled,false);
});
async function login($){
 const form=$('#login');form.elements={password:{value:'dummy'},email:{value:'test@example.com'}};
 await form.handlers.submit({preventDefault(){},currentTarget:form});
 assert.equal(form.elements.password.value,'');
}
test('finance denies unauthorized member before fetching any records',async()=>{
 let calls=0;const $=harness('js/asti-os-finance.js',async(url)=>{
 calls++;if(url.includes('/auth/'))return response({access_token:'dummy-token'});
 if(url.includes('/rpc/'))return response(false);
 throw Error('unexpected data request');
 });await login($);assert.equal(calls,2);assert.equal($('#workspace').hidden,true);assert.match($('#status').textContent,/Нет доступа/);
});
test('finance groups currencies and clears data on sign out',async()=>{
 const $=harness('js/asti-os-finance.js',async(url,options)=>{
 if(url.includes('/auth/'))return response({access_token:'dummy-token'});
 assert.equal(options.headers.Authorization,'Bearer dummy-token');
 if(url.includes('/rpc/'))return response(true);
 if(url.includes('/rest/v1/products?'))return response([{name:'Брюки',price:2500,stock:2},{name:'Куртка',price:5000,stock:4}]);
 if(url.includes('/rest/v1/asti_os_ledger?'))return response([]);
 assert.ok(url.includes('fin_docs?'));return response([{status:'closed',currency:'RUB',total:1000},{status:'cancelled',currency:'RUB',total:2000},{status:'closed',currency:'CNY',total:100}]);
 });await login($);assert.equal($('#workspace').hidden,false);assert.equal($('#rows').children.length,3);assert.equal($('#metrics').children[1].children[1].textContent,2);assert.equal($('#stock-metrics').children[1].children[1].textContent,6);assert.equal($('#stock-rows').children.length,2);assert.equal($('#restock-rows').children.length,1);assert.equal($('#restock-rows').children[0].children[2].textContent,1);$('#restock-target').value='5';$('#restock-target').handlers.change();assert.equal($('#restock-rows').children.length,2);assert.match($('#restock-summary').textContent,/4 шт/);$('#stock-search').value='курт';$('#stock-search').handlers.input();assert.equal($('#stock-rows').children.length,1);$('#logout').handlers.click();assert.equal($('#workspace').hidden,true);assert.equal($('#rows').children.length,0);assert.equal($('#stock-rows').children.length,0);assert.equal($('#stock-metrics').children.length,0);
});
test('local dashboard syntax and finance calculation',()=>{
 const source=read('asti-os-preview.html').split('<script>')[1].split('</script>')[0];
 const nodes=new Map();const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{});return nodes.get(s)},addEventListener(){}};
 const ctx={document,localStorage:{getItem(){return null},setItem(){}},Intl,Date,console};
 const result=vm.runInNewContext(source+'\nJSON.stringify(stats([{revenue:4500,cost:1900}],[{amount:500}]))',ctx);
 assert.equal(JSON.parse(result).net,2100);
});

test('shared ledger separates purchases from profit and saves only actual operations',async()=>{
 const entries=[{day:'2026-12-12',kind:'contribution',partner:'timur',amount_minor:1000000,note:'test'},{day:'2026-12-12',kind:'purchase',partner:null,amount_minor:400000,note:'test'},{day:'2026-12-12',kind:'shipping',partner:null,amount_minor:100000,note:'test'},{day:'2026-12-12',kind:'sale',partner:null,amount_minor:250000,note:'test'},{day:'2026-12-12',kind:'cogs',partner:null,amount_minor:150000,note:'test'},{day:'2026-12-12',kind:'expense',partner:null,amount_minor:20000,note:'test'}];
 let posts=0,attemptId;
 const $=harness('js/asti-os-finance.js',async(url,options)=>{
 if(url.includes('/auth/'))return response({access_token:'dummy-token'});
 if(url.includes('/rpc/'))return response(true);
 if(url.includes('/rest/v1/products?')||url.includes('fin_docs?'))return response([]);
 if(url.includes('/rest/v1/asti_os_ledger?')){
 assert.equal(options.headers.Authorization,'Bearer dummy-token');
 if(options.method==='POST'){const body=JSON.parse(options.body);posts++;if(posts===1){attemptId=body.id;throw Error('network')}assert.equal(body.id,attemptId);assert.equal(body.amount_minor,12345);assert.equal(body.partner,'said');entries.push(body);return response(null)}
 return response(entries);
 }throw Error('unexpected request');
 });
 await login($);
 const amounts=$('#ledger-metrics').children.map(c=>c.children[1].textContent.replace(/\s/g,''));
 assert.equal(amounts[6],'1000,00₽');assert.equal(amounts[8],'800,00₽');assert.equal(amounts[9],'7300,00₽');
 $('#report-month').value='2026-12';$('#report-month').handlers.change();assert.equal($('#report-metrics').children[3].children[1].textContent,'32,0%');assert.equal($('#month-rows').children.length,1);
 $('#report-day').value='2026-12-12';$('#report-day').handlers.change();assert.match($('#report-text').value,/800,00/);$('#report-day').value='2026-12-11';$('#report-day').handlers.change();assert.match($('#report-text').value,/записей нет/);
 const form=$('#ledger-form');form.elements={kind:{value:'contribution'},partner:{value:'said'},day:{value:'2026-12-12'},note:{value:'test'},amount:{value:'123,45'},correction:{checked:false}};form.reset=()=>{};
 const e={preventDefault(){},currentTarget:form};
 await form.handlers.submit(e);assert.match($('#ledger-status').textContent,/не подтверждено/);
 await form.handlers.submit(e);assert.equal(posts,2);assert.match($('#ledger-status').textContent,/сохранена/);assert.equal($('#ledger-rows').children.length,7);
 $('#logout').handlers.click();assert.equal($('#ledger-rows').children.length,0);assert.equal($('#ledger-form').hidden,true);assert.equal($('#backup-json').disabled,true);assert.equal($('#backup-csv').disabled,true);assert.equal($('#report-text').value,'');assert.equal($('#month-rows').children.length,0);
});

test('journal backup preserves amounts and prevents spreadsheet formula injection',()=>{
 const source=read('js/asti-os-finance.js');
 const start=source.indexOf('function backupJSON('),end=source.indexOf('function downloadBackup(');
 assert.ok(start>=0&&end>start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({backupJSON,backupCSV})',{Date});
 const rows=[{id:'one',day:'2026-12-12',kind:'expense',partner:null,amount_minor:-12345,note:'=SUM(1,2)'},{id:'two',day:'2026-12-12',kind:'sale',partner:null,amount_minor:67890,note:'A;"B"'}];
 const json=JSON.parse(api.backupJSON(rows));assert.equal(json.currency,'RUB');assert.equal(json.amountUnit,'kopeck');assert.equal(json.entries[0].amount_minor,-12345);assert.equal(json.entries[0].note,'=SUM(1,2)');assert.equal(json.entries.length,2);
 const csv=api.backupCSV(rows);assert.ok(csv.includes("\"'=SUM(1,2)\""));assert.ok(csv.includes('"A;""B"""'));assert.ok(csv.includes(';-12345;'));assert.equal(csv.charCodeAt(0),0xFEFF);
});

test('unified workspace navigation, quick actions and private overview cleanup',()=>{
 const nodes=new Map(),events={};let sync;
 function el(){return {hidden:false,disabled:false,textContent:'',value:'',children:[],handlers:{},attrs:{},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},querySelector(){return this.children[1]},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this.handlers[k]=f},dispatchEvent(e){this.handlers[e.type]?.(e)},scrollIntoView(){},focus(){}}}
 const $=s=>{if(!nodes.has(s))nodes.set(s,el());return nodes.get(s)};
 $('#workspace').hidden=true;$('#ledger-form').hidden=true;
 $('#ledger-form').elements={amount:el()};
 vm.runInNewContext(read('js/asti-os-workspace.js'),{document:{querySelector:$,createElement:el},window:{addEventListener(k,f){events[k]=f},scrollTo(){}},MutationObserver:class{constructor(f){sync=f}observe(){}},Event:class{constructor(type){this.type=type}}});
 assert.equal($('#overview-profit').textContent,'—');assert.equal($('#quick-sale').disabled,true);
 $('#workspace').hidden=false;$('#ledger-form').hidden=false;$('#stock-status').textContent='Актуальные опубликованные остатки';
 const metrics=a=>a.map(v=>({querySelector:()=>({textContent:v})}));
 $('#stock-metrics').children=metrics(['25','51','18']);$('#ledger-metrics').children=metrics(Array.from({length:10},(_,i)=>String(i)+' ₽'));
 $('#ledger-rows').children=[el()];events['asti-stock']({detail:[{name:'Брюки',stock:2}]});sync();
 assert.equal($('#overview-units').textContent,'51');assert.equal($('#overview-profit').textContent,'8 ₽');assert.equal($('#overview-low').children[0].children[1].textContent,'2 шт.');
 $('#nav-stock').handlers.click();assert.equal($('#view-stock').hidden,false);assert.equal($('#view-overview').hidden,true);
 $('#quick-sale').handlers.click();assert.equal($('#view-finance').hidden,false);assert.equal($('#ledger-kind').value,'sale');
 $('#workspace').hidden=true;sync();assert.equal($('#overview-profit').textContent,'—');assert.equal($('#overview-low').children.length,0);assert.equal($('#quick-sale').disabled,true);assert.equal($('#view-overview').hidden,false);
});

test('stock editor updates exact variants, never guesses ambiguous stock, prevents negative quantities',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-stock-editor.js'),{document,window});
 const {variants,change}=window.ASTIStockEditor;
 const p={stock:3,sizes:['M','L'],colors:[{name:'Чёрный',stock_by_size:{M:2,L:1}}]};
 const v=variants(p);assert.equal(v.length,2);
 const result=change(p,v[0],-1);assert.equal(result.stock,2);assert.equal(result.colors[0].stock_by_size.M,1);assert.equal(p.colors[0].stock_by_size.M,2);
 assert.equal(variants({stock:6,sizes:['M','L'],colors:[{name:'Чёрный'},{name:'Коричневый'}]}),null);
 assert.equal(variants({...p,stock:4}),null);
 const legacy={stock:1,sizes:['50','(L)'],colors:[{name:'Чёрный'}]};
 const zero=change(legacy,variants(legacy)[0],-1);assert.equal(zero.stock,0);assert.equal(zero.status,'out_of_stock');
 assert.throws(()=>change({...legacy,stock:0},variants({...legacy,stock:0})[0],-1));
 assert.equal(change({...legacy,stock:0},variants({...legacy,stock:0})[0],1).status,'in_stock');
});

test('product price edits and variant allocation preserve total and existing image metadata',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-stock-editor.js'),{document,window});
 const {detailsPatch,allocationPatch}=window.ASTIStockEditor;
 const a=detailsPatch({name:' Куртка ',price:'2500',old_price:'3000',source_price_cny:'70,50'});
 assert.equal(a.name,'Куртка');assert.equal(a.price,2500);assert.equal(a.source_price_cny,70.5);
 assert.throws(()=>detailsPatch({name:'X',price:'-5'}));assert.throws(()=>detailsPatch({name:'X',price:'2.5'}));
 const p={stock:3,colors:[{name:'Чёрный',image:'photo'},{name:'Белый'}]};
 const groups=[{name:'Чёрный',entries:[{size:'M',n:'1'},{size:'L',n:'1'}]},{name:'Белый',entries:[{size:'M',n:'1'}]}];
 const patch=allocationPatch(p,groups);
 assert.equal(patch.colors[0].image,'photo');assert.equal(patch.colors[0].stock_by_size.L,1);assert.equal(patch.sizes.length,2);
 assert.throws(()=>allocationPatch(p,[{...groups[0],entries:[{size:'M',n:''}]},groups[1]]));
 assert.throws(()=>allocationPatch(p,[{...groups[0],entries:[{size:'M',n:'9'}]},groups[1]]));
});

test('warehouse filtering and sorting retain correct product variants and unknown prices',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-stock-editor.js'),{document,window});
 const {filterProducts}=window.ASTIStockEditor;
 const rows=[{name:'Куртка',category:'Верхняя одежда',stock:4,price:5000,sizes:['M'],colors:[{name:'Чёрный'}]},{name:'Брюки',category:'Брюки',stock:1,price:2500,sizes:['L'],colors:[{name:'Чёрный'}]},{name:'Сумка',category:'Сумки',stock:0,price:null,sizes:[],colors:[]}];
 assert.equal(filterProducts(rows,'чёрный','low','','name')[0].name,'Брюки');
 assert.equal(filterProducts(rows,'','all','Сумки','name')[0].stock,0);
 assert.equal(filterProducts(rows,'','all','','price-high')[0].price,5000);
 assert.equal(filterProducts(rows,'','all','','price-high')[2].price,null);
 assert.equal(filterProducts(rows,'','all','','price-low')[0].price,2500);
 assert.equal(filterProducts(rows,'','zero','','name').length,1);
 assert.equal(rows[0].name,'Куртка');
});

test('paid sale payload requires exact variant and factual ruble amounts',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-stock-editor.js'),{document,window});
 const {saleMinor,saleBody}=window.ASTIStockEditor;
 assert.equal(saleMinor('2500,50'),250050);
 assert.throws(()=>saleMinor(''));assert.throws(()=>saleMinor('0'));assert.throws(()=>saleMinor('1.234'));
 const p={id:'p',updated_at:'2026-12-12T12:00:00Z',status:'in_stock'},v={index:1,size:'M',n:2};
 const body=saleBody(p,v,'2500','1200.50','req');
 assert.equal(body.p_request,'req');assert.equal(body.p_color,1);assert.equal(body.p_size,'M');
 assert.equal(body.p_revenue,250000);assert.equal(body.p_cost,120050);
 assert.throws(()=>saleBody(p,{...v,n:0},2500,1200,'req'));
 assert.throws(()=>saleBody({...p,status:'out_of_stock'},v,2500,1200,'req'));
});

test('warehouse new product uses actual variant counts and explicit publication consent',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-stock-editor.js'),{document,window,URL});
 const {newProduct}=window.ASTIStockEditor;
 const values={name:'Тест',category:'pants',price:'2500',old_price:'3000',source_price_cny:'70',images:'https://cdn.jsdelivr.net/test.webp',variants:'Чёрный | M | 2\nЧёрный | L | 1\nБелый | M | 1',publish:true};
 const p=newProduct(values,'test-id');
 assert.equal(p.stock,4);assert.equal(p.colors[0].stock_by_size.M,2);assert.equal(p.colors[1].stock_by_size.M,1);
 assert.equal(p.is_published,true);assert.equal(p.is_external,false);
 assert.throws(()=>newProduct({...values,publish:false},'id'));
 assert.throws(()=>newProduct({...values,variants:'Чёрный | M | -1'},'id'));
 assert.throws(()=>newProduct({...values,variants:'Чёрный | M | 2\nЧёрный | M | 1'},'id'));
 assert.throws(()=>newProduct({...values,images:'http://example.invalid/photo'},'id'));
});

test('preorders calculate item totals, known debt, archive and prohibit closing unpaid orders',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-preorders.js'),{document,window});
 const {createData,patchData,summarize,balance,stage}=window.ASTIPreorders;
 const d=createData({client:'Тест',items:'Брюки | Чёрный | M | 2 | 2500\nКуртка | Белый | L | 1 | 4000',paid:'3000'},'test-id-1234','2026-12-13T10:00:00Z');
 assert.equal(d.total,9000);assert.equal(d.items.length,2);assert.equal(balance(d),600000);
 assert.equal(stage(patchData(d,'transit','3000')),'transit');
 assert.throws(()=>patchData(d,'closed','3000'));
 assert.throws(()=>patchData(d,'closed','9000'));const issued=patchData(d,'closed','9000',undefined,undefined,'5000');assert.equal(stage(issued),'closed');assert.equal(issued.asti_os.cost_minor,500000);
 assert.equal(stage(patchData(d,'cancelled','3000')),'cancelled');
 assert.throws(()=>patchData({...d,status:'cancelled'},'new','0'));
 const unknown=createData({client:'Тест',items:'Сумка | Чёрный | ONE SIZE | 1 | 2000',paid:''},'unknown-id','2026-12-13T10:00:00Z');
 assert.equal(balance(unknown),null);
 const stats=summarize([{data:d},{data:unknown},{data:{...d,status:'cancelled'}}]);
 assert.equal(stats.active,2);assert.equal(stats.debt,600000);assert.equal(stats.unknown,1);
 assert.throws(()=>createData({client:'Тест',items:'Сумка | Чёрный | M | 1 | 2000',paid:'3000'},'id','2026-12-13T10:00:00Z'));
});

test('preorder purchase in yuan, actual rate, delivery and margin are separate from client debt',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-preorders.js'),{document,window,URL});
 const {createData,economics,balance,patchData,safeLink}=window.ASTIPreorders;
 const values={client:'Тест',items:[{name:'Брюки',type:'Брюки',color:'Чёрный',size:'M',qty:'2',rub:'2500',cny:'70',link:'https://example.com/item'}],rate:'13.5',shipping:'310',paid:'2000'};
 const d=createData(values,'test-id','2026-12-13T10:00:00Z'),e=economics(d);
 assert.equal(d.total,5000);assert.equal(d.items[0].sourcePriceCny,70);assert.equal(d.items[0].supplierUrl,'https://example.com/item');assert.equal(d.items[0].type,'Брюки');
 assert.equal(e.yuan,14000);assert.equal(e.buy,189000);assert.equal(e.cost,220000);assert.equal(e.profit,280000);assert.equal(e.margin,56);assert.equal(balance(d),300000);
 assert.equal(economics(createData({...values,rate:''},'id','2026-12-13T10:00:00Z')).profit,null);
 assert.equal(economics(createData({...values,shipping:''},'id','2026-12-13T10:00:00Z')).margin,null);
 assert.equal(economics(createData({...values,items:[{...values.items[0],cny:''}]},'id','2026-12-13T10:00:00Z')).yuan,null);
 assert.equal(economics(patchData(d,'transit','2000','14','310')).cost,227000);
 assert.throws(()=>safeLink('javascript:alert(1)'));assert.throws(()=>safeLink('https://user:pass@example.com/'));
 assert.throws(()=>createData({...values,rate:'0'},'id','2026-12-13T10:00:00Z'));
});

test('preorder partial payments, debt, payment history and unknown legacy amounts',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-preorders.js'),{document,window});
 const {createData,addPayment,paymentState,balance,summarize}=window.ASTIPreorders;
 const d=createData({client:'Тест',items:'Брюки | Чёрный | M | 2 | 2500',paid:'1000'},'payment-test','2026-12-13T10:00:00Z');
 assert.equal(paymentState(d),'partial');assert.equal(balance(d),400000);
 const p=addPayment(d,'1500.50','2026-12-13T11:00:00Z');
 assert.equal(p.asti_os.paid_minor,250050);assert.equal(balance(p),249950);
 assert.equal(p.asti_os.payments[0].amount_minor,150050);assert.equal(d.asti_os.paid_minor,100000);
 const complete=addPayment(p,'2499.50','2026-12-13T12:00:00Z');assert.equal(paymentState(complete),'paid');assert.equal(balance(complete),0);assert.equal(complete.asti_os.payments.length,2);
 assert.throws(()=>addPayment(p,'2500','now'));assert.throws(()=>addPayment(p,'0','now'));assert.throws(()=>addPayment({...p,status:'cancelled'},'1','now'));
 const unknown={...d,asti_os:{...d.asti_os,paid_minor:null}};
 assert.equal(paymentState(unknown),'unknown');assert.throws(()=>addPayment(unknown,'100','now'));
 const stats=summarize([{data:p},{data:unknown},{data:{...complete,status:'closed'}}]);assert.equal(stats.paid,250050);assert.equal(stats.debt,249950);assert.equal(stats.owing,1);assert.equal(stats.paidUnknown,1);
});

test('fixed tariff snapshots calculate delivery by weight and preserve unknown values',()=>{
 const nodes=new Map();
 const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{addEventListener(){}});return nodes.get(s)}};
 const window={};vm.runInNewContext(read('js/asti-os-preorders.js'),{document,window,URL});
 const {createData,economics,weightGrams,deliveryCalc,patchData}=window.ASTIPreorders;
 const item={name:'Брюки',type:'Брюки',color:'Чёрный',size:'M',qty:'2',rub:'3000',cny:'70',weight:'0.6'};
 const input={client:'Тест',items:[item,{...item,size:'L',qty:'1',weight:'0.8'}],rate:'13',tariff:'400',shipping:'',paid:'2000'};
 const d=createData(input,'weight-test','2026-12-13T10:00:00Z'),e=economics(d);
 assert.equal(e.weight,2000);assert.equal(e.delivery,80000);assert.equal(e.buy,273000);assert.equal(e.cost,353000);assert.equal(e.profit,547000);
 assert.equal(d.asti_os.shipping_per_kg_minor,40000);assert.equal(d.items[0].weight_g,600);
 assert.equal(economics(createData({...input,shipping:'900'},'id','2026-12-13T10:00:00Z')).delivery,90000);
 assert.equal(economics(createData({...input,items:[{...item,weight:''}]},'id','2026-12-13T10:00:00Z')).delivery,null);
 assert.equal(economics(patchData(d,'transit','2000','13','')).delivery,80000);
 assert.equal(weightGrams('0,125'),125);assert.throws(()=>weightGrams('-1'));assert.throws(()=>weightGrams('0'));
 assert.equal(deliveryCalc(d.items,null),null);
});

test('preorder financial forecast excludes archives and tracks unknown costs separately',()=>{
 const document={querySelector(){return {addEventListener(){}}}},window={};
 vm.runInNewContext(read('js/asti-os-preorders.js'),{document,window});
 const {createData,financeForecast}=window.ASTIPreorders;
 const input={client:'Тест',items:[{name:'Брюки',type:'Брюки',color:'Чёрный',size:'M',qty:'2',rub:'3000',cny:'70',weight:'0.6'}],rate:'13',tariff:'400',shipping:'',paid:'2000'};
 const d=createData(input,'id','2026-12-13T10:00:00Z');
 const e=financeForecast([{data:d},{data:{...d,status:'cancelled'}},{data:{...d,status:'closed'}}]);
 assert.equal(e.active,1);assert.equal(e.total.sum,600000);assert.equal(e.paid,200000);assert.equal(e.debt,400000);assert.equal(e.cost.sum,230000);assert.equal(e.profit.sum,370000);
 const missing=createData({...input,items:[{...input.items[0],weight:''}],paid:''},'id2','2026-12-13T10:00:00Z');
 const x=financeForecast([{data:d},{data:missing}]);assert.equal(x.cost.unknown,1);assert.equal(x.profit.unknown,1);assert.equal(x.paidUnknown,1);assert.equal(x.unknown,1);assert.equal(x.total.sum,1200000);
});

test('journal filters by operation and actual date without changing financial totals',()=>{
 const source=read('js/asti-os-finance.js');
 const start=source.indexOf('const ledgerGroups='),end=source.indexOf('function renderLedgerRows()',start);
 assert.ok(start>=0&&end>start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({filterLedger})',{kinds:{sale:'Продажа',cogs:'Себестоимость',purchase:'Закупка',shipping:'Доставка',expense:'Расход',contribution:'Вложение',repayment:'Возврат'},partners:{timur:'Тимур',said:'Саид'},Date});
 const rows=[{day:'2026-12-13',kind:'sale',amount_minor:300000,note:'Брюки'},{day:'2026-12-12',kind:'purchase',amount_minor:200000,note:'Партия'},{day:'2026-12-07',kind:'shipping',amount_minor:40000,note:'Китай'},{day:'2026-12-06',kind:'purchase',amount_minor:100000,note:'Старая партия'},{day:'2026-12-13',kind:'contribution',partner:'said',amount_minor:100000,note:'Вклад'}];
 assert.equal(api.filterLedger(rows,'purchase','','week','2026-12-13').length,2);
 assert.equal(api.filterLedger(rows,'sale','брюки','today','2026-12-13').length,1);
 assert.equal(api.filterLedger(rows,'partners','саид','month','2026-12-13').length,1);
 assert.equal(api.filterLedger(rows,'all','','all','2026-12-13').length,5);
});

test('purchase calculator uses fixed yuan rate and per-kg shipping, does not invent delivery',()=>{
 const source=read('js/asti-os-finance.js');
 const start=source.indexOf('function purchaseCalculation('),end=source.indexOf('function updatePurchaseCalc(',start);
 assert.ok(start>=0&&end>start);
 const calc=vm.runInNewContext(source.slice(start,end)+'\n purchaseCalculation');
 const p=calc({qty:'4',cny:'70',rate:'13',weight:'0.6',tariff:'400'});
 assert.equal(p.goods,364000);assert.equal(p.grams,2400);assert.equal(p.delivery,96000);assert.equal(p.total,460000);
 assert.equal(calc({qty:'4',cny:'70',rate:'13',weight:'',tariff:'400'}).delivery,null);
 assert.throws(()=>calc({qty:'4',cny:'70',rate:''}));assert.throws(()=>calc({qty:'1.5',cny:'70',rate:'13'}));
});
test('cash and profit breakdowns do not subtract procurement twice',()=>{
 const source=read('js/asti-os-finance.js'),start=source.indexOf('function moneyBreakdown('),end=source.indexOf('function renderMoneyGuide(',start);
 const calc=vm.runInNewContext(source.slice(start,end)+'\n moneyBreakdown');
 const t={cash:600000n,net:100000n,contribution:500000n,sale:300000n,repayment:0n,purchase:200000n,shipping:0n,expense:0n,cogs:200000n};
 const d=calc(t);
 assert.equal(d.cashLines.reduce((a,x)=>a+x[1],0n),d.cash);
 assert.equal(d.profitLines.reduce((a,x)=>a+x[1],0n),d.profit);
});
test('preorder payments affect cash, but issued orders affect revenue and profit',()=>{
 const source=read('js/asti-os-finance.js'),start=source.indexOf('function ledgerTotals('),end=source.indexOf('function rub(',start);
 assert.ok(start>=0&&end>start);
 const totals=vm.runInNewContext(source.slice(start,end)+'\n ledgerTotals');
 const paid=totals([{kind:'preorder_receipt',amount_minor:500000}]);
 assert.equal(paid.cash,500000n);assert.equal(paid.revenue,0n);assert.equal(paid.net,0n);
 const issued=totals([{kind:'preorder_receipt',amount_minor:500000},{kind:'preorder_sale',amount_minor:500000},{kind:'cogs',amount_minor:200000}]);
 assert.equal(issued.cash,500000n);assert.equal(issued.revenue,500000n);assert.equal(issued.gross,300000n);assert.equal(issued.net,300000n);
});
test('quick sale only offers available products with known variants',()=>{
 const document={querySelector(){return {addEventListener(){}}}},window={};
 vm.runInNewContext(read('js/asti-os-stock-editor.js'),{document,window});
 const {sellableProducts}=window.ASTIStockEditor;
 const p={name:'Брюки',category:'pants',status:'in_stock',stock:2,sizes:['M'],colors:[{name:'Чёрный',stock_by_size:{M:2}}]};
 assert.equal(sellableProducts([p],'брюки m').length,1);
 assert.equal(sellableProducts([{...p,stock:0,status:'out_of_stock'}],'').length,0);
 assert.equal(sellableProducts([{...p,stock:3}],'').length,0);
});

test('purchase details retain supplier URL, variant, weight and tariff without changing actual cash amount',()=>{
 const source=read('js/asti-os-finance.js'),start=source.indexOf('function purchaseCalculation('),end=source.indexOf('const purchaseKeys=',start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({purchaseDetails})',{URL});
 const input={name:'Брюки',type:'Брюки',color:'Чёрный',size:'M',comment:'Артикул 123',link:'https://example.com/product?id=123',qty:'4',cny:'70',rate:'13',weight:'0.6',tariff:'400'};
 const d=api.purchaseDetails(input);
 assert.equal(d.link,input.link);assert.equal(d.color,'Чёрный');assert.equal(d.size,'M');assert.equal(d.weight_g,600);assert.equal(d.goods_minor,364000);assert.equal(d.shipping_estimate_minor,96000);assert.equal(d.total_estimate_minor,460000);
 assert.equal(api.purchaseDetails({...input,tariff:''}).shipping_estimate_minor,null);
 assert.equal(api.purchaseDetails({...input,tariff:''}).weight_g,600);
 assert.throws(()=>api.purchaseDetails({...input,link:'javascript:alert(1)'}));
 assert.throws(()=>api.purchaseDetails({...input,weight:'-1',tariff:''}));
});

test('grouped purchase preserves individual variants and sums the actual planned costs',()=>{
 const source=read('js/asti-os-finance.js'),start=source.indexOf('function purchaseCalculation('),end=source.indexOf('let extraPurchaseRows=',start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({purchaseBatch})',{URL});
 const input={name:'Брюки',type:'Брюки',color:'Чёрный',size:'M',link:'https://example.com/product',qty:'2',cny:'70',rate:'13',weight:'0.6',tariff:'400'};
 const extra={color:'Белый',size:'L',qty:'3',cny:'80',weight:'0.7'};
 const d=api.purchaseBatch(input,[extra]);
 assert.equal(d.qty,5);assert.equal(d.total_weight_g,3300);assert.equal(d.goods_minor,494000);assert.equal(d.shipping_estimate_minor,132000);assert.equal(d.total_estimate_minor,626000);assert.equal(d.variants.length,2);assert.equal(d.variants[1].size,'L');assert.equal(d.variants[1].qty,3);assert.equal(d.weight_g,null);
 const missing=api.purchaseBatch(input,[{...extra,weight:''}]);assert.equal(missing.total_weight_g,null);assert.equal(missing.shipping_estimate_minor,null);assert.equal(missing.goods_minor,494000);
 assert.throws(()=>api.purchaseBatch(input,[{...extra,qty:'-1'}]));
});

test('planned purchase margin is weighted by revenue and includes delivery',()=>{
 const source=read('js/asti-os-finance.js'),start=source.indexOf('function purchaseCalculation('),end=source.indexOf('let extraPurchaseRows=',start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({purchaseBatch})',{URL});
 const input={name:'Брюки',type:'Брюки',color:'Чёрный',size:'M',qty:'2',cny:'70',rate:'13',weight:'0.6',tariff:'400',retail:'2500'};
 const extra={color:'Белый',size:'L',qty:'3',cny:'80',weight:'0.7',retail:'3000'};
 const d=api.purchaseBatch(input,[extra]);
 assert.equal(d.revenue_estimate_minor,1400000);assert.equal(d.total_estimate_minor,626000);assert.equal(d.profit_estimate_minor,774000);
 assert.ok(Math.abs(d.margin_pct-55.285714285714285)<1e-8);
 assert.equal(d.variants[0].margin_pct,54);assert.equal(d.variants[1].retail_minor,300000);
 assert.equal(api.purchaseBatch(input,[{...extra,retail:''}]).margin_pct,null);
 assert.equal(api.purchaseBatch(input,[{...extra,weight:''}]).profit_estimate_minor,null);
 assert.ok(api.purchaseBatch({...input,retail:'500'}).margin_pct<0);
 assert.throws(()=>api.purchaseBatch({...input,retail:'0'}));
});

test('receipt matching rejects missing variants and ambiguous legacy stock',()=>{
 const source=read('js/asti-os-finance.js'),start=source.indexOf('function purchaseVariants('),end=source.indexOf('async function loadSupplies(',start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({supplyMatches})');
 const p={stock:3,colors:[{name:'Чёрный',stock_by_size:{M:2,L:1}}]};
 const d={variants:[{color:'чёрный',size:'M',qty:2},{color:'Чёрный',size:'L',qty:1}]};
 assert.equal(api.supplyMatches(p,d),true);
 assert.equal(api.supplyMatches({...p,stock:4},d),false);
 assert.equal(api.supplyMatches(p,{variants:[{color:'Белый',size:'M',qty:1}]}),false);
 assert.equal(api.supplyMatches(p,{variants:[{color:'Чёрный',size:'XL',qty:1}]}),false);
 assert.equal(api.supplyMatches({stock:3,colors:[{name:'Чёрный',sizes:['M','L']}]},d),false);
});

test('verified unit cost only uses matching stock version, variant and remaining quantity',()=>{
 const source=read('js/asti-os-stock-editor.js'),start=source.indexOf('function knownUnitCost('),end=source.indexOf('function saleEditor(',start);
 const api=vm.runInNewContext(source.slice(start,end)+'\n({knownUnitCost})');
 const p={id:'a',updated_at:'v1'},v={index:0,size:'M',n:3};
 const row={product_id:'a',color_index:0,size:'M',stock_version:'v1',units:3,cost_minor:345001};
 assert.equal(api.knownUnitCost(p,v,[row]),115000);
 assert.equal(api.knownUnitCost({...p,updated_at:'v2'},v,[row]),null);
 assert.equal(api.knownUnitCost(p,{...v,n:2},[row]),null);
 assert.equal(api.knownUnitCost(p,{...v,size:'L'},[row]),null);
 assert.equal(api.knownUnitCost(p,{...v,index:-1},[row]),null);
});

test('ASTI OS restores tab session on reload, renews expired tokens, and clears on logout',async()=>{
 const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 let passwordCalls=0,refreshCalls=0,logoutCalls=0,expected='access-1';
 const fetcher=async(url,options)=>{
  if(url.includes('grant_type=password')){passwordCalls++;return response({access_token:'access-1',refresh_token:'refresh-1',expires_in:3600})}
  if(url.includes('grant_type=refresh_token')){refreshCalls++;assert.equal(JSON.parse(options.body).refresh_token,'refresh-1');expected='access-2';return response({access_token:expected,refresh_token:'refresh-2',expires_in:3600})}
  if(url.includes('/auth/v1/logout')){logoutCalls++;return response({})}
  assert.equal(options.headers.Authorization,'Bearer '+expected);
  if(url.includes('is_fin_member'))return response(true);
  return response([]);
 };
 const first=harness('js/asti-os-finance.js',fetcher,storage);await login(first);
 assert.equal(first('#workspace').hidden,false);assert.equal(passwordCalls,1);
 const key='asti-os-session-v1',saved=JSON.parse(data.get(key));assert.equal(saved.refresh_token,'refresh-1');assert.equal(Object.hasOwn(saved,'password'),false);
 const second=harness('js/asti-os-finance.js',fetcher,storage);await settle();await settle();
 assert.equal(second('#workspace').hidden,false);assert.equal(second('#login').hidden,true);assert.equal(passwordCalls,1);assert.equal(refreshCalls,0);
 storage.setItem(key,JSON.stringify({...saved,expires_at:1}));
 const third=harness('js/asti-os-finance.js',fetcher,storage);await settle();await settle();
 assert.equal(third('#workspace').hidden,false);assert.equal(third('#login').hidden,true);assert.equal(refreshCalls,1);assert.equal(JSON.parse(data.get(key)).refresh_token,'refresh-2');
 third('#logout').handlers.click();await settle();assert.equal(third('#workspace').hidden,true);assert.equal(data.has(key),false);assert.equal(logoutCalls,1);
});

test('Silver dashboard uses recorded sales and purchases without invented activity',()=>{
 const source=read('js/asti-os-silver.js'),start=source.indexOf('function aggregate('),end=source.indexOf('function dateNow(',start);
 const aggregate=vm.runInNewContext(source.slice(start,end)+'\n aggregate');
 const rows=aggregate([{day:'2026-12-12',kind:'sale',amount_minor:300000},{day:'2026-12-12',kind:'preorder_sale',amount_minor:50000},{day:'2026-12-12',kind:'purchase',amount_minor:100000},{day:'2026-12-12',kind:'cogs',amount_minor:50000},{day:'2026-12-11',kind:'sale',amount_minor:-10000}],7,'2026-12-12');
 assert.equal(rows.length,7);assert.equal(rows[6].sale,3500);assert.equal(rows[6].purchase,1000);assert.equal(rows[6].records,3);assert.equal(rows[5].sale,-100);assert.equal(rows[0].records,0);
});
test('Silver navigation contains only the four working sections',()=>{
 const html=read('asti-os-silver.html');
 const nav=html.match(/<nav class="nav"[\s\S]*?<\/nav>/)?.[0]||'';
 assert.deepEqual([...nav.matchAll(/<button[^>]+id="nav-([^"]+)"/g)].map(m=>m[1]),['overview','stock','preorders','finance']);
 assert.doesNotMatch(nav,/<span>Продажи<\/span>|<span>Закупки<\/span>/);
});
test('Silver layout preserves all original functional element identifiers',()=>{
 const ids=s=>[...s.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
 const original=ids(read('asti-os-finance.html')),silver=ids(read('asti-os-silver.html'));
 assert.equal(silver.length,new Set(silver).size);for(const id of original)assert.ok(silver.includes(id),id);
 assert.ok(read('asti-os-silver.html').includes('js/asti-os-silver.js'));
});


test('dashboard exposes separate cash, revenue, profit, partner investment and active preorder debt',()=>{
 const html=read('asti-os-silver.html'),workspace=read('js/asti-os-workspace.js'),preorders=read('js/asti-os-preorders.js'),finance=read('js/asti-os-finance.js');
 for(const id of ['overview-cash','overview-sales','overview-profit','overview-contributions','overview-debt','overview-units','overview-cards','overview-low-count'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(workspace, /\['contributions',13\]/);
 assert.match(workspace, /dashboardSnapshot/);
 assert.match(workspace, /#preorder-cards/);
 assert.match(workspace, /Известно: /);
 assert.match(workspace, /Не удалось рассчитать остаток/);
 assert.match(workspace, /preorder\.unknown\?'Известно: '/);
 assert.match(preorders, /function dashboardSnapshot\(\)\{return request\?\{\.\.\.summarize\(rows\)\}:null\}/);
 assert.match(finance, /Вложения всего за вычетом возвратов/);
});


test('preorder sync migration reconciles only active orders and dashboard warns when migration is absent',()=>{
 const sql=read('supabase/asti-os-preorder-finance-sync.sql'),finance=read('js/asti-os-finance.js'),workspace=read('js/asti-os-workspace.js');
 assert.match(sql,/create or replace function public\.asti_os_reconcile_active_preorders/);
 assert.match(sql,/coalesce\(data->>'status',''\) not in \('closed','cancelled'\)/);
 assert.match(sql,/coalesce\(data->'asti_os'->>'stage',''\) not in \('closed','cancelled'\)/);
 assert.match(sql,/grant execute on function public\.asti_os_reconcile_active_preorders\(\) to authenticated/);
 assert.doesNotMatch(sql,/public\.is_admin\(\)/);
 assert.match(sql,/public\.is_fin_member\(\)/);
 assert.match(finance,/asti_os_reconcile_active_preorders/);
 assert.match(finance,/preorderFinanceSync==='ready'/);\n assert.match(finance,/\['ready','incomplete','rpc-error'\]\.includes\(preorderFinanceSync\)/);
 assert.match(finance,/rpc-error/);
 assert.match(finance,/preorderFinanceSync='ready'/);
 assert.match(workspace,/Синхронизация ручных предзаказов ASTI OS не установлена/);
 assert.match(workspace,/оплаты и выдачи не отражаются в деньгах и прибыли журнала/);
});


test('overview explains the meaning and limits of each financial KPI',()=>{
 const html=read('asti-os-silver.html');
 assert.match(html,/id="overview-cash"/);
 assert.match(html,/class="card overview-explain"/);
 assert.ok(html.indexOf('class="card overview-explain"')>html.indexOf('</section></div>',html.indexOf('id="overview-contributions"')));
 assert.match(html,/а не баланс банковской карты/);
 assert.match(html,/Предоплаты до выдачи сюда не входят/);
 assert.match(html,/Это не прибыль/);
});
