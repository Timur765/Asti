'use strict';
// Run with Node.js 20+ on the VPS. No dependencies; no private customer data.
const fs=require('node:fs/promises');
const path=require('node:path');
const timeout=8000;
const pages=['/','/catalog.html'];
function stockSummary(rows){return {cards:rows.length,units:rows.reduce((n,r)=>n+r.stock,0),low:rows.filter(r=>r.stock<=2).length}}
async function checkPage(origin,p,fetcher=fetch){
 try{const r=await fetcher(new URL(p,origin),{signal:AbortSignal.timeout(timeout),redirect:'follow'});const body=await r.text();return {page:p,ok:r.ok&&/ASTI/i.test(body),status:r.status}}catch{return {page:p,ok:false,status:0}}
}
async function loadStock(origin,key,fetcher=fetch){
 const url=new URL('/rest/v1/products',origin);
 const q=new URLSearchParams({select:'id,stock',is_published:'eq.true',status:'eq.in_stock',stock:'gt.0',order:'id.asc'});
 const headers={apikey:key};if(!key.startsWith('sb_'))headers.Authorization='Bearer '+key;
 const rows=[];
 for(let offset=0;offset<100000;offset+=200){
 const r=await fetcher(url+'?'+q+'&limit=200&offset='+offset,{headers,signal:AbortSignal.timeout(timeout),redirect:'error'});
 if(!r.ok)throw Error('catalog unavailable');const batch=await r.json();if(!Array.isArray(batch)||!batch.every(x=>Number.isSafeInteger(x.stock)&&x.stock>0))throw Error('invalid catalog');
 rows.push(...batch);if(batch.length<200)return stockSummary(rows);
 }throw Error('catalog pagination limit');
}
function report(checks,stock){return ['ASTI — контроль магазина',...checks.map(c=>(c.ok?'OK':'ОШИБКА')+' '+c.page+' (HTTP '+(c.status||'нет ответа')+')'),stock?'В наличии: '+stock.cards+' карточек / '+stock.units+' шт.':'Склад: данные недоступны',stock?'Низкий остаток (1–2 шт.): '+stock.low+' карточек':''].filter(Boolean).join('\n')}
async function notify(text,env,fetcher=fetch){if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)throw Error('Telegram not configured');const r=await fetcher('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text}),signal:AbortSignal.timeout(timeout),redirect:'error'});if(!r.ok||!(await r.json()).ok)throw Error('Telegram failed')}
async function main(env=process.env,args=process.argv.slice(2)){
 const mode=args.includes('--daily')?'daily':'check',send=args.includes('--send');
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)throw Error('Missing public catalog configuration');
 const origin=env.ASTI_SITE_URL||'https://asti-shop.ru';
 const checks=await Promise.all(pages.map(p=>checkPage(origin,p)));
 let stock=null;try{stock=await loadStock(env.SUPABASE_URL,env.SUPABASE_ANON_KEY)}catch{}
 const ok=checks.every(c=>c.ok)&&!!stock, message=report(checks,stock);console.log(message);
 if(send){
  if(mode==='daily')await notify(message,env);
  else{
   const state=env.ASTI_MONITOR_STATE;if(!state||!path.isAbsolute(state))throw Error('Set ASTI_MONITOR_STATE to an absolute private file path');
   let last=null;try{last=(JSON.parse(await fs.readFile(state,'utf8'))).ok}catch(e){if(e.code!=='ENOENT')throw Error('Invalid monitor state')}
   if(last!==ok&&(last!==null||!ok))await notify(message,env);
   await fs.mkdir(path.dirname(state),{recursive:true,mode:0o700});
   const tmp=state+'.'+process.pid+'.tmp';await fs.writeFile(tmp,JSON.stringify({ok,checkedAt:new Date().toISOString()}),{mode:0o600,flag:'wx'});await fs.rename(tmp,state);
  }
 }
 if(!ok)process.exitCode=1;
}
module.exports={stockSummary,checkPage,loadStock,report,notify};
if(require.main===module)main().catch(()=>{console.error('ASTI monitor: configuration or delivery error');process.exitCode=2});
