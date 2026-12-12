'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
function harness(p,fetcher){
 const nodes=new Map();
 function el(){return {hidden:false,disabled:false,value:'',textContent:'',children:[],handlers:{},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},get lastChild(){return this.children.at(-1)},addEventListener(n,f){this.handlers[n]=f},querySelector(){return this.button??=el()}}}
 const $=s=>{if(!nodes.has(s))nodes.set(s,el());return nodes.get(s)};
 const document={querySelector:$,createElement:el,addEventListener(){}};
 const window={ASTI_CONFIG:{SUPABASE_URL:'https://vmxpylqftsjyzlavoqfj.supabase.co',SUPABASE_ANON_KEY:'test-public-key'},addEventListener(){}};
 const ctx={document,window,URL,URLSearchParams,fetch:fetcher,Intl,Date,console,localStorage:{getItem(){return null},setItem(){}}};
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
 assert.ok(url.includes('fin_docs?'));return response([{status:'closed',currency:'RUB',total:1000},{status:'cancelled',currency:'RUB',total:2000},{status:'closed',currency:'CNY',total:100}]);
 });await login($);assert.equal($('#workspace').hidden,false);assert.equal($('#rows').children.length,3);assert.equal($('#metrics').children[1].children[1].textContent,2);assert.equal($('#stock-metrics').children[1].children[1].textContent,6);assert.equal($('#stock-rows').children.length,2);$('#stock-search').value='курт';$('#stock-search').handlers.input();assert.equal($('#stock-rows').children.length,1);$('#logout').handlers.click();assert.equal($('#workspace').hidden,true);assert.equal($('#rows').children.length,0);assert.equal($('#stock-rows').children.length,0);assert.equal($('#stock-metrics').children.length,0);
});
test('local dashboard syntax and finance calculation',()=>{
 const source=read('asti-os-preview.html').split('<script>')[1].split('</script>')[0];
 const nodes=new Map();const document={querySelector(s){if(!nodes.has(s))nodes.set(s,{});return nodes.get(s)},addEventListener(){}};
 const ctx={document,localStorage:{getItem(){return null},setItem(){}},Intl,Date,console};
 const result=vm.runInNewContext(source+'\nJSON.stringify(stats([{revenue:4500,cost:1900}],[{amount:500}]))',ctx);
 assert.equal(JSON.parse(result).net,2100);
});
