#!/usr/bin/env python3
from pathlib import Path
import os, shutil, tempfile, subprocess
from datetime import datetime
root=Path("/var/www/asti-preview/asti-os-v2")
html=root/"finance.html"
target=root/"js/asti-stock-layout.js"
s=html.read_text()
stock=(root/"js/asti-os-stock-editor.js").read_text()
assert "function galleryEditor(" in stock and "function setupProductForm(" in stock
assert 'id="new-product-form"' in s
assert s.count("</style>")==1 and s.count("</body>")==1
if "ASTI_STOCK_LAYOUT_V10" in s:
    raise SystemExit("V10 already installed")
js=r"""
'use strict';
(function(){
 const form=document.getElementById('new-product-form');
 if(!form||form.classList.contains('asti-stock-form'))return;
 const f=form.elements,variants=form.querySelector('.quick-variants');
 const gallery=[...form.children].find(n=>n.querySelector('input[type=file]'));
 const label=k=>f[k]?.closest('label');
 const names=['name','category','price','old_price','source_price_cny','description','publish'];
 const labels=Object.fromEntries(names.map(k=>[k,label(k)]));
 const save=f.namedItem('submit'),status=document.getElementById('new-product-status');
 if(!variants||!gallery||!save||!status||Object.values(labels).some(x=>!x))return;
 function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt)n.textContent=txt;return n}
 function group(title,nodes){
  const section=el('section','asti-stock-group'),grid=el('div','asti-stock-fields');
  section.append(el('h3','asti-stock-heading',title),grid);grid.append(...nodes);return section
 }
 function enhance(box){
  if(box.classList.contains('asti-stock-variant'))return;
  const labels=[...box.children].filter(n=>n.tagName==='LABEL');
  const chips=[...box.children].filter(n=>n.classList.contains('quick-chips'));
  if(labels.length!==3||chips.length!==3)return;
  const [colorLabel,sizeLabel,qtyLabel]=labels,[colors,sizes,controls]=chips;
  const color=colorLabel.querySelector('input'),size=sizeLabel.querySelector('input');
  if(!color||!size)return;
  const options=[...colors.querySelectorAll('button')].map(b=>b.textContent.trim());
  const select=el('select','asti-stock-select');select.add(new Option('Выбрать',''));
  options.forEach(x=>select.add(new Option(x,x)));
  select.add(new Option('Другой цвет…','__custom__'));
  let custom=false;
  function colorSync(){
   if(options.includes(color.value)){select.value=color.value;color.hidden=true;custom=false}
   else if(color.value||custom){select.value='__custom__';color.hidden=false}
   else{select.value='';color.hidden=true}
  }
  select.onchange=()=>{
   custom=select.value==='__custom__';
   color.value=custom?'':select.value;
   color.dispatchEvent(new Event('input',{bubbles:true}));
   if(custom)color.focus();
  };
  color.addEventListener('input',colorSync);colorLabel.insertBefore(select,color);colors.hidden=true;colorSync();
  const customSize=el('button','asti-stock-custom','Свой размер');customSize.type='button';
  let editing=false;
  function sizeSync(){
   const buttons=[...sizes.querySelectorAll('button')].filter(b=>b!==customSize);
   const known=buttons.some(b=>b.textContent.trim()===size.value);
   for(const b of buttons)b.setAttribute('aria-pressed',String(b.textContent.trim()===size.value));
   if(known)editing=false;
   size.hidden=known||(!size.value&&!editing);
  }
  customSize.onclick=()=>{editing=true;size.hidden=false;size.focus()};
  sizes.addEventListener('click',e=>{if(e.target!==customSize){editing=false;sizeSync()}});
  size.addEventListener('input',sizeSync);
  sizes.append(customSize);sizeLabel.append(sizes);sizeLabel.classList.add('asti-stock-wide');sizeSync();
  controls.classList.add('asti-stock-wide');
  box.append(colorLabel,qtyLabel,sizeLabel,controls);
  box.classList.add('asti-stock-variant');
 }
 const enhanceAll=()=>{for(const box of variants.children){if(box.classList.contains('allocation-group'))enhance(box)}};
 enhanceAll();new MutationObserver(enhanceAll).observe(variants,{childList:true});
 const left=el('div','asti-stock-left'),right=el('div','asti-stock-right');
 gallery.classList.add('asti-stock-gallery');
 gallery.prepend(el('h3','asti-stock-heading','Фотографии'));
 labels.name.classList.add('asti-stock-wide');
 const catText=[...labels.category.childNodes].find(n=>n.nodeType===3);
 if(catText)catText.textContent='Тип вещи';
 const info=group('Информация о товаре',[labels.name,labels.category]);
 variants.classList.add('asti-stock-group');
 const desc=el('details','asti-stock-group');desc.append(el('summary','','Описание товара'),labels.description);
 const prices=group('Цены',[labels.source_price_cny,labels.price,labels.old_price]);
 const publish=group('Публикация',[labels.publish]);
 labels.publish.classList.add('asti-stock-wide');
 const footer=el('div','asti-stock-footer');footer.append(save,status);
 left.append(gallery,info,variants,desc);right.append(prices,publish,footer);
 form.append(left,right);form.classList.add('asti-stock-form');
})();
"""
css=r"""
/* ASTI_STOCK_LAYOUT_V10 */
#new-product-form.asti-stock-form{display:grid!important;grid-template-columns:minmax(0,1.5fr) minmax(240px,1fr)!important;gap:12px!important;max-width:none!important;margin-top:12px;align-items:start}
#new-product-form.asti-stock-form [hidden]{display:none!important}
#new-product-form .asti-stock-left,#new-product-form .asti-stock-right{display:grid;min-width:0;gap:10px;align-content:start}
#new-product-form .asti-stock-group,#new-product-form .asti-stock-gallery{min-width:0;padding:12px;border:1px solid #303030;background:#1b1b1b;border-radius:12px}
#new-product-form .asti-stock-gallery p:empty{display:none}
#new-product-form .asti-stock-heading{font-size:14px;margin:0 0 8px;font-weight:650;letter-spacing:0}
#new-product-form .asti-stock-fields,#new-product-form .asti-stock-variant{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 10px}
#new-product-form .asti-stock-wide{grid-column:1/-1}
#new-product-form .asti-stock-fields label,#new-product-form .asti-stock-variant label{min-width:0;margin:0!important;gap:4px;font-size:12px}
#new-product-form .asti-stock-fields input:not([type=checkbox]),#new-product-form .asti-stock-variant input,#new-product-form select{min-width:0;width:100%;padding:8px 10px;min-height:38px;background:#141414;border-color:#333}
#new-product-form .asti-stock-variant{padding:10px;margin:8px 0;background:#171717;border-color:#303030}
#new-product-form .asti-stock-variant .quick-chips{gap:4px}
#new-product-form .asti-stock-variant .quick-chip,#new-product-form .asti-stock-custom{padding:5px 9px;min-height:36px;font-size:12px}
#new-product-form .asti-stock-variant .quick-chip[aria-pressed=true]{background:#e2e2e2!important;color:#111!important;border-color:#e2e2e2!important}
#new-product-form .asti-stock-footer>button{width:100%;background:#e5e5e5;color:#111;border-color:#e5e5e5;min-height:42px}
#new-product-form .asti-stock-footer p:empty{display:none}
#new-product-form .asti-stock-group summary{cursor:pointer;font-size:13px}
#new-product-form .asti-stock-group textarea{min-height:80px;width:100%}
@media(min-width:1050px){#new-product-form .asti-stock-right{position:sticky;top:12px}}
@media(max-width:850px){#new-product-form.asti-stock-form{grid-template-columns:1fr!important;gap:8px!important}#new-product-form .asti-stock-group,#new-product-form .asti-stock-gallery{padding:10px}#new-product-form .asti-stock-fields input:not([type=checkbox]),#new-product-form .asti-stock-variant input,#new-product-form select{font-size:16px;min-height:44px}#new-product-form .asti-stock-variant .quick-chip,#new-product-form .asti-stock-custom{min-height:40px}}
"""
updated=s.replace("</style>",css+"\n</style>",1).replace("</body>",'<script defer src="/asti-os-v2/js/asti-stock-layout.js?v=10"></script></body>',1)
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/"layout.js";p.write_text(js);subprocess.run(["node","--check",str(p)],check=True)
backup=Path("/root")/("asti-before-stock-layout-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir(mode=0o700)
shutil.copy2(html,backup/"finance.html")
if target.exists():shutil.copy2(target,backup/target.name)
def atomic(path,data,mode):
    with tempfile.NamedTemporaryFile(mode="w",dir=path.parent,delete=False) as f:
        f.write(data);name=f.name
    os.chmod(name,mode);os.replace(name,path)
atomic(target,js,0o644)
atomic(html,updated,html.stat().st_mode & 0o777)
print("ASTI STOCK V10 OK")
print("Backup:",backup)
print("Static syntax check only; no database writes.")
