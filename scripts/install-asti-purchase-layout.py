#!/usr/bin/env python3
"""Install compact purchase UI without replacing session, stock or database code."""
from pathlib import Path
import os, re, shutil, subprocess, tempfile
from datetime import datetime

root=Path("/var/www/asti-preview/asti-os-v2")
html=root/"finance.html"
session=root/"js/asti-session-v3.js"
stock=root/"js/asti-os-stock-editor.js"
target=root/"js/asti-purchase-layout.js"
s=html.read_text()
finance=session.read_text()
stock_code=stock.read_text()
checks={
 "binary upload": "instanceof Blob" in finance,
 "purchase gallery": "ASTI_PURCHASE_PHOTOS" in finance and "setupPurchasePhotos();" in finance,
 "purchase photo save": "entry.purchase_details.images=photoUrls(" in finance,
 "receipt prefill": "d.images.join(" in finance,
 "receipt images payload": "p_images:images" in finance,
 "stock gallery": "function galleryEditor(" in stock_code,
 "purchase markup": all(('id="'+x+'"') in s for x in ['purchase-calc','buy-name','buy-type','buy-color','buy-size','buy-result','buy-apply','buy-extra-variants','buy-add-variant'])
}
for name,ok in checks.items():
    print(("OK   " if ok else "FAIL ")+name)
if not all(checks.values()):
    raise SystemExit("Stopped before editing: incompatible version.")
for p in (session,stock):
    subprocess.run(["node","--check",str(p)],check=True)

js=r"""
'use strict';
(function(){
 const panel=document.getElementById('purchase-calc');
 if(!panel||panel.classList.contains('asti-buy-layout'))return;
 const find=id=>document.getElementById(id);
 const grid=panel.querySelector(':scope > .form-grid');
 const title=panel.querySelector(':scope > h3');
 const gallery=[...panel.children].find(n=>n.querySelector('#buy-photos'));
 const extra=find('buy-extra-variants'),add=find('buy-add-variant'),result=find('buy-result'),apply=find('buy-apply');
 const hint=panel.querySelector(':scope > p.hint');
 const names=['name','type','link','color','size','qty','cny','retail','rate','weight','tariff','comment'];
 const fields=Object.fromEntries(names.map(k=>[k,find('buy-'+k)?.closest('label')]));
 const chips=Object.fromEntries(['type','color','size'].map(k=>[k,find('buy-'+k+'-chips')]));
 if(!grid||!title||!gallery||!extra||!add||!result||!apply||!hint||Object.values(fields).some(x=>!x)||Object.values(chips).some(x=>!x))return;
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
 function dropdown(key){
   const input=find('buy-'+key),label=fields[key],root=chips[key];
   const options=[...root.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(Boolean);
   if(!options.length)return;
   const select=el('select','asti-buy-select');
   const blank=new Option('Выбрать','');select.add(blank);
   options.forEach(x=>select.add(new Option(x,x)));
   const custom='__asti_custom__';select.add(new Option('Свой вариант…',custom));
   let editing=false;
   function sync(){
     const v=input.value;
     if(options.includes(v)){editing=false;select.value=v;input.hidden=true}
     else if(v||editing){select.value=custom;input.hidden=false}
     else{select.value='';input.hidden=true}
   }
   select.addEventListener('change',()=>{
     editing=select.value===custom;
     if(!editing)input.value=select.value;
     else if(options.includes(input.value))input.value='';
     input.dispatchEvent(new Event('input',{bubbles:true}));
     if(editing)input.focus();
   });
   input.addEventListener('input',sync);
   input.form?.addEventListener('reset',()=>queueMicrotask(()=>{editing=false;sync()}));
   select.setAttribute('aria-label',key==='type'?'Тип вещи':'Цвет');
   label.insertBefore(select,input);root.hidden=true;sync();
 }
 dropdown('type');dropdown('color');
 const sizeInput=find('buy-size');
 const sizeBox=el('div','asti-buy-size');
 const customSize=el('button','asti-buy-custom','Свой размер');customSize.type='button';
 let customEditing=false;
 function syncSize(){
   const known=[...chips.size.querySelectorAll('button')].some(b=>b.textContent.trim()===sizeInput.value);
   if(known)customEditing=false;
   sizeInput.hidden=known||(!sizeInput.value&&!customEditing);
   if(!sizeInput.value&&sizeInput.hidden)customEditing=false;
 }
 customSize.onclick=()=>{customEditing=true;sizeInput.hidden=false;sizeInput.focus()};
 sizeInput.addEventListener('input',syncSize);
 chips.size.addEventListener('click',()=>{customEditing=false;syncSize()});
 sizeInput.form?.addEventListener('reset',()=>queueMicrotask(()=>{customEditing=false;syncSize()}));
 sizeBox.append(chips.size,customSize);fields.size.append(sizeBox);syncSize();
 const left=el('div','asti-buy-left'),right=el('aside','asti-buy-right');
 function group(heading,nodes){
   const section=el('section','asti-buy-group');
   section.append(el('h3','asti-buy-heading',heading));
   const g=el('div','asti-buy-fields');g.append(...nodes);section.append(g);return section
 }
 fields.name.classList.add('asti-buy-span');fields.link.classList.add('asti-buy-span');
 fields.size.classList.add('asti-buy-span');fields.comment.classList.add('asti-buy-span');
 const info=group('Товар',[fields.name,fields.type,fields.link]);
 const variants=group('Цвет, размер и количество',[fields.color,fields.qty,fields.size,fields.cny,fields.retail]);
 const logistics=el('details','asti-buy-group asti-buy-logistics');logistics.append(el('summary','','Доставка и дополнительные настройки'));
 const lg=el('div','asti-buy-fields');lg.append(fields.weight,fields.tariff,fields.rate,fields.comment);logistics.append(lg);
 gallery.classList.add('asti-buy-gallery');
 left.append(gallery,info,variants,extra,add,logistics);
 const help=el('details','asti-buy-help');help.append(el('summary','','Как учитывается закупка'),hint);
 right.append(el('h3','asti-buy-heading','Финансовый расчёт'),result,apply,help);
 title.textContent='Новая закупка';grid.remove();
 panel.append(left,right);panel.classList.add('asti-buy-layout');
})();
"""
css=r"""
/* ASTI_PURCHASE_LAYOUT_V9 */
#purchase-calc.asti-buy-layout:not([hidden]){display:grid!important;grid-template-columns:minmax(0,1.65fr) minmax(240px,1fr);gap:12px!important;background:transparent!important;border:0!important;padding:0!important;align-items:start}
#purchase-calc.asti-buy-layout>h3{grid-column:1/-1;font-size:19px}
#purchase-calc .asti-buy-left,#purchase-calc .asti-buy-right{min-width:0;display:grid;gap:8px;align-content:start}
#purchase-calc .asti-buy-group,#purchase-calc .asti-buy-gallery,#purchase-calc .asti-buy-right{background:#1b1b1b;border:1px solid #303030;border-radius:12px;padding:12px}
#purchase-calc .asti-buy-gallery p:empty{display:none}
#purchase-calc .asti-buy-heading{font-size:14px;font-weight:650;margin:0 0 8px!important;color:#f1f1f1}
#purchase-calc .asti-buy-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 10px}
#purchase-calc .asti-buy-span{grid-column:1/-1}
#purchase-calc .asti-buy-fields label{min-width:0;margin:0!important;display:grid;align-content:start;gap:4px!important}
#purchase-calc .asti-buy-fields input,#purchase-calc .asti-buy-fields select{width:100%;min-width:0;box-sizing:border-box}
#purchase-calc .asti-buy-fields [hidden],#purchase-calc.asti-buy-layout [hidden]{display:none!important}
#purchase-calc .asti-buy-size{display:flex;flex-wrap:wrap;gap:5px}
#purchase-calc .asti-buy-custom{font-size:11px;padding:5px 8px;color:#bbb}
#purchase-calc .asti-buy-logistics summary,#purchase-calc .asti-buy-help summary{cursor:pointer;font-size:12px;color:#ddd;padding:3px 0}
#purchase-calc .asti-buy-logistics[open] .asti-buy-fields{margin-top:8px}
#purchase-calc .asti-buy-right #buy-result{white-space:pre-line;line-height:1.75;font-size:13px;padding:0 0 6px}
#purchase-calc .asti-buy-right #buy-apply{width:100%;min-height:40px}
#purchase-calc .asti-buy-right #buy-apply:not(:disabled){background:#e8e8e8;color:#111;border-color:#e8e8e8}
#purchase-calc .asti-buy-help .hint{margin:8px 0 0!important}
#purchase-calc .purchase-variant .form-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
#purchase-calc #buy-add-variant{margin-top:0!important}
#new-product-form{max-width:980px}
#new-product-form .quick-variants>.allocation-group{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px}
#new-product-form .quick-variants>.allocation-group>.quick-chips{grid-column:1/-1}
#new-product-form .quick-variants>.allocation-group label{margin:2px 0}
@media(min-width:1050px){#purchase-calc .asti-buy-right{position:sticky;top:12px}}
@media(max-width:850px){#purchase-calc.asti-buy-layout:not([hidden]){grid-template-columns:1fr!important;gap:8px!important}#purchase-calc .asti-buy-group,#purchase-calc .asti-buy-gallery,#purchase-calc .asti-buy-right{padding:10px}#purchase-calc .asti-buy-fields input,#purchase-calc .asti-buy-fields select{font-size:16px!important;min-height:44px!important}#purchase-calc .asti-buy-custom,#purchase-calc .asti-buy-size button{min-height:40px!important}}
@media(max-width:350px){#purchase-calc .asti-buy-fields{grid-template-columns:1fr}}
"""
if "ASTI_PURCHASE_LAYOUT_V9" in s:
    raise SystemExit("Layout already installed; no changes.")
assert s.count("</style>")==1 and s.count("</body>")==1
assert "asti-purchase-layout.js" not in s
updated=s.replace("</style>",css+"\n</style>",1).replace("</body>",'<script defer src="/asti-os-v2/js/asti-purchase-layout.js?v=9"></script></body>',1)
# Validate new JS before touching the live files.
with tempfile.TemporaryDirectory() as d:
    test=Path(d)/"layout.js";test.write_text(js)
    subprocess.run(["node","--check",str(test)],check=True)
backup=Path("/root")/("asti-before-layout-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir(mode=0o700)
shutil.copy2(html,backup/"finance.html")
if target.exists(): shutil.copy2(target,backup/target.name)
def atomic(path,data,mode):
    with tempfile.NamedTemporaryFile(mode="w",dir=path.parent,delete=False) as f:
        f.write(data);name=f.name
    os.chmod(name,mode)
    os.replace(name,path)
atomic(target,js,0o644)
atomic(html,updated,html.stat().st_mode & 0o777)
print("ASTI LAYOUT V9 OK")
print("Backup:",backup)
print("Static checks only: no purchase, receipt, product or database writes performed.")
