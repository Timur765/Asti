#!/usr/bin/env python3
from pathlib import Path
import re, json, os, shutil, tempfile, subprocess, base64
from datetime import datetime
root=Path("/var/www/asti-preview/asti-os-v2")
original=root/"finance.html"
h=original.read_text()
assert "ASTI MOBILE V15" in h and "ASTI_APPROVED_V12" in h, "Expected ASTI OS V15"
assert h.count("</head>")==1 and h.count("</body>")==1
for id in ['workspace','view-overview','nav-overview','nav-stock','nav-preorders','nav-finance','refresh','logout']:
    assert 'id="'+id+'"' in h, "Missing "+id
dest=root/"mobile"
assert not dest.exists(), "Mobile directory already exists; no files changed"
prefix="/asti-os-v2/mobile/"
# Separate page, same tested business logic. No iframe or external JS dependencies.
h=re.sub(r'<link\b[^>]*\brel=["\x27](?:manifest|apple-touch-icon(?:-precomposed)?|icon)["\x27][^>]*>', '', h, flags=re.I)
h=re.sub(r'<meta\b[^>]*\bname=["\x27](?:apple-mobile-web-app-capable|apple-mobile-web-app-status-bar-style|apple-mobile-web-app-title|theme-color|mobile-web-app-capable|viewport)["\x27][^>]*>', '', h, flags=re.I)
h=re.sub(r'<title>.*?</title>','<title>ASTI OS</title>',h,count=1,flags=re.S|re.I)
head="""
<base href="/asti-os-v2/">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#111111">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="apple-mobile-web-app-title" content="ASTI OS">
<link rel="manifest" href="/asti-os-v2/mobile/manifest.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="/asti-os-v2/mobile/icon.png">
<link rel="icon" href="/asti-os-v2/mobile/icon.png">
<link rel="stylesheet" href="/asti-os-v2/mobile/app.css?v=1">
"""
h=h.replace("</head>",head+"</head>",1)
h=h.replace("</body>",'<script defer src="/asti-os-v2/mobile/app.js?v=1"></script></body>',1)
css=r"""
/* Standalone mobile workspace */
:root{color-scheme:dark;--app-bg:#111;--app-card:#191919;--app-muted:#a0a0a0}
html,body{background:#111!important;margin:0!important;min-height:100%;width:100%;overflow-x:clip}
body{padding:0!important;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important;font-size:14px!important}
main:has(#workspace:not([hidden])){max-width:620px!important;margin:0 auto!important;min-height:100dvh!important;padding:0!important}
#workspace:not([hidden]){display:block!important;min-height:100dvh!important}
#workspace .views{min-height:0!important;max-width:none!important;margin:0!important;padding:12px 14px calc(88px + env(safe-area-inset-bottom))!important}
#workspace .view{min-width:0!important;width:100%;padding:0!important}
#workspace .viewhead{min-height:0!important;margin:0 0 12px!important}
#workspace .viewhead .eyebrow{display:none}
#workspace .viewhead h2{font-size:23px!important;line-height:1.2}
#workspace .viewhead p{font-size:12px}
#workspace .nav{position:fixed!important;inset:auto 0 0!important;top:auto!important;width:100%!important;max-width:620px!important;margin:0 auto!important;min-height:0!important;height:auto!important;display:flex!important;flex-direction:row!important;gap:4px!important;align-items:stretch;padding:7px 8px calc(8px + env(safe-area-inset-bottom))!important;border:0!important;border-top:1px solid #282828!important;border-radius:0!important;background:#101010!important;z-index:40;box-sizing:border-box;overflow:visible!important}
#workspace .nav>button{flex:1!important;min-width:0!important;min-height:48px;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:5px!important;padding:6px 2px!important;font-size:11px!important;border-radius:10px!important}
#workspace .nav>button span{font-size:11px!important;white-space:nowrap;line-height:1.2}
#workspace .nav>button svg{width:19px!important;height:19px!important;flex:none}
#workspace .nav>button[aria-current=true]{background:#222!important}
#workspace .nav>.asti-approved-brand,#workspace .nav>.asti-approved-side,#workspace .nav>.asti-nav-search,#workspace .nav>small,#workspace .nav>.nav-footer,#workspace .nav>.asti-nav-extra,#workspace .nav>#silver-nav-sale,#workspace .nav>#silver-nav-purchase{display:none!important}
#workspace .asti-mobile-actions{display:none!important}
.asti-appbar{position:sticky;top:0;z-index:30;background:#111f;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:calc(10px + env(safe-area-inset-top)) 14px 10px;border-bottom:1px solid #252525}
.asti-app-brand{display:flex;align-items:center;gap:9px;min-width:0}
.asti-app-brand img{width:34px;height:34px;border-radius:9px;object-fit:cover}
.asti-app-brand strong{display:block;font-size:15px;letter-spacing:1.1px}
.asti-app-brand small{display:block;font-size:10px;color:#999}
.asti-app-tools{display:flex;gap:6px}
.asti-app-tools button{border:1px solid #333;border-radius:10px;background:#1a1a1a;color:#ddd;min-width:42px;min-height:42px;padding:8px;font-size:18px}
.asti-app-menu{position:absolute;right:14px;top:100%;min-width:190px;background:#202020;border:1px solid #383838;border-radius:12px;box-shadow:0 12px 30px #0009;padding:5px}
.asti-app-menu[hidden]{display:none!important}
.asti-app-menu button{display:block;text-align:left;width:100%;background:transparent;border:0;padding:12px;color:#eee;font-size:14px}
#workspace .asti-dash{gap:10px}
#workspace .asti-dash-top{margin:0 0 3px!important}
#workspace .asti-dash-top h2{font-size:22px!important}
#workspace .asti-period{padding:3px;gap:1px}
#workspace .asti-period button{font-size:11px;padding:8px 7px;min-height:36px}
#workspace .asti-dash-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important}
#workspace .asti-dash-card{padding:14px!important;border-radius:14px!important;min-width:0;box-sizing:border-box}
#workspace .asti-metric,#workspace .asti-metric:last-child{height:auto!important;min-height:100px!important;display:grid;align-content:space-between;gap:7px!important}
#workspace .asti-metric-label{font-size:12px;line-height:1.35}
#workspace .asti-metric-note{font-size:11px;line-height:1.35}
#workspace .asti-metric-value{font-size:24px!important;line-height:1.15;overflow-wrap:anywhere}
#workspace .asti-metric:last-child{grid-column:1/-1;min-height:88px!important}
#workspace .asti-chart-head{flex-wrap:wrap}
#workspace .asti-chart-wrap{min-height:0!important;margin-top:8px}
#workspace .asti-chart-wrap svg{width:100%!important;height:auto!important}
#workspace .asti-chart-detail{font-size:11px;line-height:1.4}
#workspace .asti-dash-lower{grid-template-columns:1fr!important;gap:10px!important}
#workspace .asti-dash-lower>.asti-dash-card{min-height:0!important}
#workspace .asti-approved-mini>div{min-width:0;padding:10px}
#workspace .asti-dash-quick{padding:12px!important}
#workspace .asti-quick-row{display:grid;grid-template-columns:1fr 1fr;gap:7px}
#workspace .asti-quick-row button{min-height:44px;font-size:13px}
#workspace .asti-mobile-finance-picker{display:block!important}
#workspace .finance-tabs.asti-mobile-tabs-ready{display:none!important}
#workspace #asti-mobile-finance-select{display:block;width:100%;min-height:44px;font-size:16px}
#workspace #new-product-form.asti-stock-form,#workspace #purchase-calc.asti-buy-layout:not([hidden]){grid-template-columns:1fr!important;gap:10px!important}
#workspace .asti-stock-left,#workspace .asti-stock-right,#workspace .asti-buy-left,#workspace .asti-buy-right{min-width:0;position:static!important}
#workspace .asti-stock-fields,#workspace .asti-buy-fields,#workspace .asti-stock-variant{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px 8px!important}
#workspace .card{padding:12px!important;border-radius:14px!important}
#workspace .card h2{font-size:18px}
#workspace input:not([type=checkbox]):not([type=radio]),#workspace select,#workspace textarea{font-size:16px!important;max-width:100%;min-width:0;box-sizing:border-box}
#workspace label,#workspace p,#workspace .num,#workspace .hint{overflow-wrap:anywhere;white-space:normal}
#workspace .scroll{overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch}
#workspace [hidden]{display:none!important}
@media(min-width:851px){#workspace .nav .asti-approved-brand,#workspace .nav .asti-approved-side,#workspace .nav .asti-nav-search{display:none!important}}
@media(max-width:350px){#workspace .asti-metric-value{font-size:21px!important}#workspace .nav>button span{font-size:10px!important}}
"""
js=r"""
'use strict';
(function(){
 function init(){
  const w=document.getElementById('workspace');if(!w||document.getElementById('asti-appbar'))return;
  const make=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
  const click=id=>document.getElementById(id)?.click();
  const bar=make('div','asti-appbar');bar.id='asti-appbar';
  const brand=make('div','asti-app-brand'),img=make('img');img.src='/asti-os-v2/mobile/icon.png';img.alt='';
  const names=make('div');names.append(make('strong','','ASTI OS'),make('small','','Рабочее пространство'));brand.append(img,names);
  const tools=make('div','asti-app-tools'),refresh=make('button','','↻'),more=make('button','','⋯');
  refresh.type=more.type='button';refresh.setAttribute('aria-label','Обновить данные');more.setAttribute('aria-label','Дополнительные действия');more.setAttribute('aria-expanded','false');
  refresh.onclick=()=>click('refresh');
  const menu=make('div','asti-app-menu');menu.hidden=true;
  const toggle=open=>{menu.hidden=!open;more.setAttribute('aria-expanded',String(open))};
  more.onclick=()=>toggle(menu.hidden);
  for(const [label,action] of [['Продажи',()=>{click('nav-finance');document.querySelector('[data-fin-tab="sale"]')?.click()}],['Закупки',()=>{click('nav-finance');document.querySelector('[data-fin-tab="purchase"]')?.click()}],['Выйти',()=>click('logout')]]){
    const b=make('button','',label);b.type='button';b.onclick=()=>{toggle(false);action()};menu.append(b)
  }
  tools.append(refresh,more);bar.append(brand,tools,menu);w.prepend(bar);
  document.addEventListener('click',e=>{if(!bar.contains(e.target))toggle(false)});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')toggle(false)});
  // Put the real existing quick actions before the chart on mobile.
  const dash=document.getElementById('asti-dash'),quick=dash?.querySelector('.asti-dash-quick'),chart=dash?.querySelector('.asti-dash-chart');
  if(quick&&chart)chart.before(quick);
  const originalRefresh=document.getElementById('refresh');
  const sync=()=>{refresh.disabled=!!originalRefresh?.disabled};
  if(originalRefresh)new MutationObserver(sync).observe(originalRefresh,{attributes:true,attributeFilter:['disabled']});sync();
  // Cache no account, financial or API data. Network-only offline fallback.
  if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('/asti-os-v2/mobile/sw.js',{scope:'/asti-os-v2/mobile/'}).catch(()=>{});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
"""
sw=r"""
'use strict';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 if(event.request.mode!=='navigate'||!new URL(event.request.url).pathname.startsWith('/asti-os-v2/mobile/'))return;
 event.respondWith(fetch(event.request).catch(()=>new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ASTI OS</title><body style="background:#111;color:#eee;font:16px system-ui;padding:24px"><h1>ASTI OS</h1><p>Нет подключения к серверу. Проверьте интернет.</p><button onclick="location.reload()">Повторить</button></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
"""
# Compact grayscale version of the approved ASTI OS icon.
icon=base64.b64decode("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")
# Check PNG integrity with standard library before installing.
import struct,zlib
assert icon.startswith(b'\x89PNG\r\n\x1a\n')
pos=8
while pos<len(icon):
    size=struct.unpack(">I",icon[pos:pos+4])[0];chunk=icon[pos+4:pos+8+size]
    assert len(chunk)==size+4
    crc=struct.unpack(">I",icon[pos+8+size:pos+12+size])[0]
    assert zlib.crc32(chunk)&0xffffffff==crc
    pos+=size+12
assert pos==len(icon)
manifest={"id":prefix,"name":"ASTI OS","short_name":"ASTI OS","lang":"ru","start_url":prefix+"index.html","scope":prefix,"display":"standalone","background_color":"#111111","theme_color":"#111111","icons":[{"src":prefix+"icon.png","sizes":"180x180","type":"image/png","purpose":"any"}]}
with tempfile.TemporaryDirectory() as d:
    for name,data in [('app.js',js),('sw.js',sw)]:
        f=Path(d)/name;f.write_text(data);subprocess.run(["node","--check",str(f)],check=True)
stage=Path(tempfile.mkdtemp(prefix=".mobile-install-",dir=root))
try:
    for name,data in [('index.html',h),('app.css',css),('app.js',js),('sw.js',sw),('manifest.webmanifest',json.dumps(manifest,ensure_ascii=False))]:
        f=stage/name;f.write_text(data);f.chmod(0o644)
    (stage/'icon.png').write_bytes(icon);(stage/'icon.png').chmod(0o644)
    stage.chmod(0o755)
    assert not dest.exists()
    os.rename(stage,dest)
finally:
    if stage.exists():shutil.rmtree(stage)
print("ASTI MOBILE PWA OK")
print("Open: https://asti-shop.ru/asti-os-v2/mobile/index.html")
print("Separate files only. Existing desktop page, session scripts, and database unchanged.")
print("Syntax and icon CRC checked. HTTPS serving, login and iPhone installation still require testing.")
