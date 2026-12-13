#!/usr/bin/env python3
"""Apply the approved 1180px ASTI preview to the live V11 layout, without database writes."""
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile, subprocess, re
root=Path("/var/www/asti-preview/asti-os-v2")
html=root/"finance.html"
dash=root/"js/asti-dashboard-v11.js"
target=root/"js/asti-dashboard-v12.js"
h=html.read_text()
s=dash.read_text()
assert "ASTI_REFERENCE_V11" in h and "ASTI_STOCK_LAYOUT_V10" in h and "ASTI_PURCHASE_LAYOUT_V9" in h
if "ASTI_APPROVED_V12" in h: raise SystemExit("V12 already installed")
def change(a,b):
    global s
    assert s.count(a)==1, "Version mismatch: "+a[:70]
    s=s.replace(a,b,1)
change("nav.prepend(search);",r"""
 nav.prepend(search);
 const brand=el('div','asti-approved-brand');
 brand.append(el('strong','','ASTI'),el('small','','OS'));
 nav.prepend(brand);
 const side=el('div','asti-approved-side');
 const sideCard=el('div','asti-approved-sidecard'),sideCount=el('p','','—'),sideLow=el('p','','—');
 sideCard.append(el('strong','','ASTI SHOP'),sideCount,sideLow);
 const account=el('div','asti-approved-account'),avatar=el('span','','A'),accountText=el('div');
 accountText.append(el('strong','','ASTI OS'),el('small','','Рабочее пространство'));account.append(avatar,accountText);
 side.append(sideCard,account);
 const actions=document.querySelector('header .actions');
 if(actions)side.append(actions);
 const sideStatus=el('small','asti-approved-status');
 side.append(sideStatus);nav.append(side);
""")
change("oh.append(el('h3','','Последние операции'),button('Финансы',()=>click('nav-finance'),'asti-link-button'));",r"""oh.append(el('h3','','Продажи и закупки'),button('Финансы',()=>click('nav-finance'),'asti-link-button'));""")
change("if(!bins.some(b=>b.count)){chart.append(el('p','asti-empty','За этот период нет записей о продажах'));return}", "const hasSales=bins.some(b=>b.count);")
change("const hi=Math.max(100,...bins.map(b=>b.value))","const hi=Math.max(hasSales?100:100000,...bins.map(b=>b.value))")
change("g.append(svg('path',{d:line+' L'","if(hasSales)g.append(svg('path',{d:line+' L'")
change("chart.append(g,detail);",r"""if(!hasSales){g.append(svg('text',{x:(L+w-R)/2,y:(T+h-B)/2,fill:'#aaa','text-anchor':'middle','font-size':12},'Нет записей о продажах'));detail.textContent='Данные появятся после внесения продаж.'}
  chart.append(g,detail);""")
# Rebuild the two bottom panels using only real data.
a=s.index("  inventoryBody.replaceChildren();ops.replaceChildren();")
b=s.index("  for(const [b,id] of shortcuts)",a)
s=s[:a]+r"""  inventoryBody.replaceChildren();ops.replaceChildren();
  sideCount.textContent=items?items.length+' карточек в наличии':'Склад недоступен';
  sideLow.textContent=items?items.filter(r=>r.stock>0&&r.stock<=2).length+' позиций с низким остатком':'';
  sideStatus.textContent=$('#status')?.textContent||'';
  if(items){
   const low=items.filter(r=>r.stock>0&&r.stock<=2).length,normal=items.filter(r=>r.stock>2).length,total=low+normal;
   const tabs=el('div','asti-approved-tabs');
   const stockTab=button('Остатки',()=>{stockView='counts';render()}),unitTab=button('Ассортимент',()=>{stockView='units';render()});
   stockTab.setAttribute('aria-pressed',String(stockView==='counts'));unitTab.setAttribute('aria-pressed',String(stockView==='units'));tabs.append(stockTab,unitTab);
   const nums=stockView==='counts'?[normal,low]:[items.filter(r=>r.stock>2).reduce((a,r)=>a+r.stock,0),items.filter(r=>r.stock<=2).reduce((a,r)=>a+r.stock,0)];
   const n=nums[0]+nums[1],bar=el('div','asti-stock-bar'),a=el('span','asti-stock-normal'),b=el('span','asti-stock-low');
   a.style.width=(n?nums[0]/n*100:0)+'%';b.style.width=(n?nums[1]/n*100:0)+'%';bar.append(a,b);
   const mini=el('div','asti-approved-mini');
   ['Достаточно','Заканчиваются'].forEach((label,i)=>{const box=el('div');box.append(el('small','',label),el('strong','',String(nums[i])+(stockView==='units'?' шт.':'')));mini.append(box)});
   inventoryBody.append(tabs,bar,mini);
  }else inventoryBody.append(el('p','asti-empty','Данные склада недоступны'));
  ops.append(el('strong','asti-approved-turnover',current?.length?money(sum(current,'sale')):'—'));
  const legend=el('div','asti-approved-legend');
  for(const label of ['Продажи','Закупки'])legend.append(el('span','',label));ops.append(legend);
  const bars=el('div','asti-approved-bars');
  const count=Math.min(days,8),bins=Array.from({length:count},()=>({sale:0,purchase:0}));
  for(const r of current||[]){const offset=Math.round((new Date(r.day+'T12:00:00Z')-start)/86400000),i=Math.min(count-1,Math.max(0,Math.floor(offset*count/days)));if(r.kind==='sale'||r.kind==='purchase')bins[i][r.kind]+=r.amount_minor}
  const maximum=Math.max(1,...bins.flatMap(b=>[Math.abs(b.sale),Math.abs(b.purchase)]));
  for(const b of bins){const pair=el('div');for(const k of ['sale','purchase']){const bar=el('i');bar.style.height=(Math.abs(b[k])/maximum*100)+'%';bar.title=(k==='sale'?'Продажи: ':'Закупки: ')+money(b[k]);pair.append(bar)}bars.append(pair)}
  ops.append(bars);
  if(!current?.some(r=>r.kind==='sale'||r.kind==='purchase'))ops.append(el('small','asti-approved-noops',ledger?'Нет записей за период':'Данные недоступны'));
  else if(bins.some(b=>b.sale<0||b.purchase<0))ops.append(el('small','asti-approved-noops','Высота показывает абсолютную сумму; знак — в подсказке.'));
"""+s[b:]
change("let queued=false;","let stockView='counts';\n let queued=false;")
# ensure the state variable is initialized before first render, and observe status
change("'#ledger-status','#ledger-rows'","'#ledger-status','#ledger-rows','#status'")
css=r"""
/* ASTI_APPROVED_V12 */
html{color-scheme:dark}
body{background:#29282d!important;font:14px/1.45 Arial,Helvetica,sans-serif!important}
main:has(#workspace:not([hidden])){max-width:1180px!important;width:100%;min-height:820px;margin:0 auto!important;padding:0!important;background:#111;border-radius:18px;border:1px solid #252525;box-shadow:0 12px 40px #0002;position:relative}
main:has(#workspace:not([hidden]))>header{display:none!important}
main:has(#workspace:not([hidden]))>#status{position:absolute;width:1px;height:1px;min-height:0;padding:0;overflow:hidden;clip-path:inset(50%)}
#workspace:not([hidden]){display:grid!important;grid-template-columns:252px minmax(0,1fr);gap:0;align-items:start}
#workspace .nav{position:sticky!important;top:12px!important;inset:auto!important;width:auto!important;min-height:818px!important;padding:24px 16px 18px!important;display:flex;flex-direction:column;gap:4px!important;border-right:1px solid #151515;border-radius:18px 0 0 18px;background:#0d0d0d!important;overflow:visible}
#workspace .nav .asti-approved-brand{display:flex;align-items:baseline;gap:6px;margin:0 10px 24px;font-size:19px;letter-spacing:3px}
.asti-approved-brand small{color:#8b8b8b!important;font-size:10px!important;letter-spacing:1px;padding:0!important}
#workspace .nav .asti-nav-search{margin:0 0 10px}
#workspace .nav .asti-nav-search input{border:0!important;border-radius:20px!important;background:#191919!important;font-size:13px;padding:9px 14px;min-height:36px}
#workspace .nav>small{font-size:12px;letter-spacing:0;text-transform:none;color:#777;padding:8px 10px 3px}
#workspace .nav>button{padding:9px 12px;font-size:14px;border-radius:10px;gap:11px}
#workspace .nav>button[aria-current=true]{background:#1a1a1a!important}
#workspace .nav .nav-footer{display:none!important}
.asti-approved-side{margin-top:auto;padding-top:22px}
.asti-approved-sidecard{background:#191919;border-radius:14px;padding:15px 16px;color:#a0a0a0;font-size:12px}
.asti-approved-sidecard strong{display:block;color:#d4d4d4;font-weight:500;margin-bottom:8px}
.asti-approved-sidecard p{margin:6px 0}
.asti-approved-account{display:flex;align-items:center;gap:10px;margin:12px 0 6px;padding:8px 5px}
.asti-approved-account>span{display:grid;place-items:center;background:#242424;border-radius:8px;width:32px;height:32px;font-size:12px;font-weight:700}
.asti-approved-account strong{font-size:13px;font-weight:500}
#workspace .nav .asti-approved-account small,#workspace .nav .asti-approved-status{display:block;font-size:10px;letter-spacing:0;padding:0;color:#888}
.asti-approved-side .actions{display:flex;gap:5px;margin:5px 0}
#workspace .nav .asti-approved-side .actions button{flex:1;background:#191919;border:1px solid #292929;padding:7px;font-size:11px}
#workspace .views{width:100%;max-width:none!important;margin:0!important;padding:24px 16px 18px;min-width:0}
#workspace .view{padding:0!important;gap:14px}
.asti-dash{gap:14px}
.asti-dash-top{margin:2px 0 7px}
.asti-dash-top h2{font-size:20px;font-weight:500}
.asti-dash-top p{display:none}
.asti-dash-metrics{gap:14px}
.asti-dash-card{padding:21px 23px;border:0;border-radius:14px;background:#191919}
.asti-metric{height:122px;display:flex;flex-direction:column;justify-content:space-between;gap:4px}
.asti-metric-label{font-size:12px;color:#b0b0b0}
.asti-metric-value{font-size:27px;font-weight:650;letter-spacing:-.7px}
.asti-metric-note{font-size:11px}
.asti-dash-card h3{font-size:12px;font-weight:400;color:#b0b0b0;letter-spacing:0!important}
.asti-chart-value{font-size:25px}
.asti-chart-wrap{min-height:0;margin-top:16px}
.asti-chart-wrap svg{max-height:none}
.asti-dash-lower{gap:14px}
.asti-dash-lower>.asti-dash-card{min-height:228px}
.asti-approved-tabs{display:flex;gap:22px;margin-top:16px;border-bottom:1px solid #303030}
.asti-approved-tabs button{font-size:12px;color:#999;background:transparent;border:0;border-radius:0;padding:0 2px 10px}
.asti-approved-tabs button[aria-pressed=true]{border-bottom:2px solid #e8e8e8;color:#eee}
.asti-stock-bar{height:7px;gap:4px;margin:13px 0;background:none}
.asti-stock-bar span{border-radius:6px}
.asti-stock-normal{background:#ddd}.asti-stock-low{background:#626262}
.asti-approved-mini{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.asti-approved-mini>div{border:1px solid #323232;border-radius:9px;padding:12px}
.asti-approved-mini small{font-size:12px;color:#999}
.asti-approved-mini strong{display:block;font-size:23px;margin-top:5px}
.asti-approved-turnover{font-size:28px;font-weight:600;letter-spacing:-.6px;display:block;margin:13px 0 4px}
.asti-approved-legend{display:flex;gap:10px;font-size:11px;color:#aaa;margin-bottom:12px}
.asti-approved-legend span:before{content:"";display:inline-block;width:7px;height:7px;border-radius:2px;background:#ddd;margin-right:4px}
.asti-approved-legend span+span:before{background:#555}
.asti-approved-bars{height:82px;display:flex;align-items:end;gap:12px;border-bottom:1px solid #333}
.asti-approved-bars div{display:flex;align-items:end;gap:3px;flex:1;height:100%}
.asti-approved-bars i{width:50%;background:#c9c9c9;border-radius:2px 2px 0 0}
.asti-approved-bars i+i{background:#555}
.asti-approved-noops{font-size:11px;display:block;margin-top:7px;color:#999}
.asti-dash-quick{padding:15px 23px}
#workspace .card{border-color:transparent!important}
@media(min-width:851px){body{padding:64px 32px}main:not(:has(#workspace:not([hidden]))){padding:20px!important;max-width:620px!important;margin:auto}main:not(:has(#workspace:not([hidden]))) header .brand{position:static;width:auto}}
@media(max-width:850px){
 body{padding:0;background:#111!important}
 main:has(#workspace:not([hidden])){border:0;border-radius:0;min-height:100vh}
 #workspace:not([hidden]){display:block!important}
 #workspace .views{padding:18px 12px calc(88px + env(safe-area-inset-bottom))}
 #workspace .nav{position:fixed!important;inset:auto 0 0!important;top:auto!important;width:auto!important;min-height:0!important;padding:7px 4px calc(7px + env(safe-area-inset-bottom))!important;flex-direction:row;border-radius:0;gap:2px!important}
 #workspace .nav>button{flex:1;min-width:0;padding:7px 1px;font-size:10px;gap:3px}
 #workspace .nav .asti-approved-brand,#workspace .nav .asti-approved-side,#workspace .nav .asti-nav-search{display:none!important}
 .asti-dash{gap:10px}.asti-dash-card{padding:15px}.asti-metric{height:102px}.asti-metric:last-child{height:82px}
 .asti-metric-value{font-size:22px}.asti-chart-value{font-size:23px}
 .asti-dash-metrics{grid-template-columns:1fr 1fr;gap:8px}
 .asti-dash-lower{grid-template-columns:1fr;gap:10px}
 .asti-dash-top h2{font-size:19px}
}
"""
# On mobile keep the existing refresh/logout controls in reach using the header.
# Do not move the real buttons into the sidebar; use responsive placement via CSS.
# The dashboard code moves them, so expose them in a mobile top strip instead.
s=s.replace("if(actions)side.append(actions);","if(actions){const mobile=el('div','asti-mobile-actions');overview.before(mobile);const media=matchMedia('(max-width:850px)');const place=()=>{(media.matches?mobile:side).append(actions)};media.addEventListener('change',place);place()}")
css+="\n.asti-mobile-actions{display:none}@media(max-width:850px){.asti-mobile-actions{display:flex;justify-content:flex-end;margin-bottom:8px}.asti-mobile-actions button{font-size:11px;padding:6px 9px}}\n"
# Fix desktop sticky position: inset shorthand must precede top.
css=css.replace("top:12px!important;inset:auto!important","inset:auto!important;top:12px!important")
# Empty graph should not report an artificial total on hover.
s=s.replace("if(!hasSales){g.append", "if(!hasSales){g.style.pointerEvents='none';g.append")
assert h.count("</style>")==1
h=h.replace("</style>",css+"\n</style>",1)
h,n=re.subn(r'/asti-os-v2/js/asti-dashboard-v11\.js(?:\?[^"]*)?"','/asti-os-v2/js/asti-dashboard-v12.js?v=12"',h,count=1)
assert n==1
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/"dashboard.js";p.write_text(s);subprocess.run(["node","--check",str(p)],check=True)
backup=Path("/root")/("asti-before-approved-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir(mode=0o700)
shutil.copy2(html,backup/"finance.html")
def atomic(path,data,mode):
    with tempfile.NamedTemporaryFile(mode="w",dir=path.parent,delete=False) as f:
        f.write(data);name=f.name
    os.chmod(name,mode);os.replace(name,path)
atomic(target,s,0o644)
atomic(html,h,html.stat().st_mode & 0o777)
print("ASTI APPROVED V12 OK")
print("Backup:",backup)
print("Static syntax check only; browser verification required. No database or session changes.")
