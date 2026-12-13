#!/usr/bin/env python3
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile, subprocess
root=Path("/var/www/asti-preview/asti-os-v2")
p=root/"finance.html"
target=root/"js/asti-mobile-finance.js"
h=p.read_text()
assert "ASTI_FULL_WIDTH_V13" in h, "V13 required"
if "ASTI_MOBILE_FINANCE_V14" in h:
    raise SystemExit("V14 already installed")
assert h.count("</style>")==1 and h.count("</body>")==1
assert all('data-fin-tab="'+key+'"' in h for key in ['all','sale','purchase','expense','partners','analytics'])
js=r"""
'use strict';
(function(){
 function init(){
  const tabs=document.querySelector('#view-finance .finance-tabs');
  if(!tabs||document.getElementById('asti-mobile-finance-select'))return;
  const buttons=[...tabs.querySelectorAll('button[data-fin-tab]')];
  if(buttons.length<2)return;
  const labels={all:'Обзор финансов',sale:'Продажи',purchase:'Закупки',expense:'Расходы',partners:'Вложения',analytics:'Аналитика'};
  const wrap=document.createElement('div');wrap.className='asti-mobile-finance-picker';
  const select=document.createElement('select');select.id='asti-mobile-finance-select';select.setAttribute('aria-label','Раздел финансов');
  for(const b of buttons){const key=b.dataset.finTab;select.add(new Option(labels[key]||b.textContent.trim(),key))}
  wrap.append(select);tabs.before(wrap);
  function sync(){const current=buttons.find(b=>b.getAttribute('aria-pressed')==='true');if(current)select.value=current.dataset.finTab}
  select.addEventListener('change',()=>{buttons.find(b=>b.dataset.finTab===select.value)?.click();sync()});
  const obs=new MutationObserver(sync);
  for(const b of buttons)obs.observe(b,{attributes:true,attributeFilter:['aria-pressed']});
  tabs.classList.add('asti-mobile-tabs-ready');sync();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
"""
css=r"""
/* ASTI_MOBILE_FINANCE_V14 */
.asti-mobile-finance-picker{display:none}
@media(max-width:850px){
 #view-finance .finance-tabs.asti-mobile-tabs-ready{display:none!important}
 #view-finance .asti-mobile-finance-picker{display:block;width:100%;margin:2px 0 8px;min-width:0}
 #workspace #asti-mobile-finance-select{
  display:block;width:100%;min-height:44px;box-sizing:border-box;
  font:500 16px/1.3 system-ui,sans-serif;
  color:#eee;background-color:#1b1b1b!important;
  border:1px solid #333!important;border-radius:10px;padding:10px 12px;
 }
}
"""
updated=h.replace("</style>",css+"\n</style>",1).replace("</body>",'<script defer src="/asti-os-v2/js/asti-mobile-finance.js?v=14"></script></body>',1)
with tempfile.TemporaryDirectory() as d:
    test=Path(d)/"mobile.js";test.write_text(js);subprocess.run(["node","--check",str(test)],check=True)
backup=Path("/root")/("asti-before-mobile-finance-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir(mode=0o700)
shutil.copy2(p,backup/"finance.html")
if target.exists():shutil.copy2(target,backup/target.name)
def atomic(path,data,mode):
    with tempfile.NamedTemporaryFile(mode="w",dir=path.parent,delete=False) as f:
        f.write(data);name=f.name
    os.chmod(name,mode);os.replace(name,path)
atomic(target,js,0o644)
atomic(p,updated,p.stat().st_mode & 0o777)
print("ASTI MOBILE FINANCE V14 OK")
print("Backup:",backup)
print("Syntax checked; no database or session changes. Browser verification required.")
