'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {stockSummary,checkPage,loadStock,report,notify}=require('./asti-os-monitor.cjs');
test('stock aggregation',()=>assert.deepEqual(stockSummary([{stock:1},{stock:2},{stock:6}]),{cards:3,units:9,low:2}));
test('healthy page and rejected page',async()=>{assert.equal((await checkPage('https://example.com','/',async()=>({ok:true,status:200,text:async()=>'<title>ASTI</title>'}))).ok,true);assert.equal((await checkPage('https://example.com','/',async()=>({ok:true,status:200,text:async()=>''}))).ok,false);assert.equal((await checkPage('https://example.com','/',async()=>{throw Error('network')})).ok,false)});
test('catalog response',async()=>{assert.deepEqual(await loadStock('https://example.com','test',async()=>({ok:true,json:async()=>[{stock:2}]})),{cards:1,units:2,low:1})});
test('report never presents unavailable stock as zero',()=>assert.match(report([],null),/недоступны/));
test('telegram request shape',async()=>{let sent;await notify('test',{TELEGRAM_BOT_TOKEN:'dummy',TELEGRAM_CHAT_ID:'123'},async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true})}});assert.deepEqual(sent,{chat_id:'123',text:'test'})});
