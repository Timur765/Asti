#!/usr/bin/env python3
"""Extend the approved V12 design to the viewport, preserving all behavior."""
from pathlib import Path
from datetime import datetime
import os, shutil, tempfile
root=Path("/var/www/asti-preview/asti-os-v2")
p=root/"finance.html"
h=p.read_text()
assert "ASTI_APPROVED_V12" in h, "V12 required"
assert "ASTI_REFERENCE_V11" in h
if "ASTI_FULL_WIDTH_V13" in h:
    raise SystemExit("V13 already installed")
assert h.count("</style>")==1
css=r"""
/* ASTI_FULL_WIDTH_V13 */
html,body{min-height:100%;margin:0}
body{background:#111!important;padding:0!important}
main:has(#workspace:not([hidden])){
 width:100%!important;max-width:none!important;min-height:100vh!important;
 margin:0!important;padding:0!important;border:0!important;border-radius:0!important;
 background:#111!important;box-shadow:none!important;box-sizing:border-box
}
#workspace:not([hidden]){min-height:100vh}
#workspace .views{box-sizing:border-box}
@media(min-width:851px){
 #workspace:not([hidden]){
  display:grid!important;grid-template-columns:252px minmax(0,1fr)!important;
  align-items:start;gap:0!important;min-height:100vh
 }
 #workspace .nav{
  position:sticky!important;top:0!important;inset:auto!important;top:0!important;
  height:100vh!important;height:100dvh!important;min-height:0!important;
  width:100%!important;box-sizing:border-box;border-radius:0!important;
  padding:24px 16px 18px!important;overflow-y:auto!important;overflow-x:hidden;
  border-right:1px solid #1d1d1d;background:#0d0d0d!important
 }
 #workspace .views{
  width:100%!important;max-width:none!important;min-width:0;
  margin:0!important;padding:26px 26px 24px!important;
  background:#111;min-height:100vh
 }
 #workspace .view{min-width:0}
 .asti-dash{gap:16px}
 .asti-dash-metrics{gap:16px}
 .asti-metric{height:auto;min-height:122px}
 .asti-dash-chart .asti-chart-wrap svg{max-height:300px;width:100%;height:auto}
 .asti-dash-lower{gap:16px}
 #workspace .asti-approved-side{flex-shrink:0}
 #workspace .asti-nav-search{flex-shrink:0}
 #workspace .nav>button{flex-shrink:0}
}
@media(min-width:1600px){
 #workspace .views{padding:30px 32px!important}
 .asti-dash-chart .asti-chart-wrap svg{max-height:340px}
}
@media(max-width:850px){
 main:has(#workspace:not([hidden])){min-height:100vh!important}
 #workspace .views{width:100%!important;padding:18px 12px calc(88px + env(safe-area-inset-bottom))!important}
 #workspace .nav{border-radius:0!important}
}
main:not(:has(#workspace:not([hidden]))){margin:0 auto!important}
"""
updated=h.replace("</style>",css+"\n</style>",1)
# Verify that this update changes only the inline CSS.
assert updated.replace(css+"\n","",1)==h
backup=Path("/root")/("asti-before-full-width-"+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))
backup.mkdir(mode=0o700)
shutil.copy2(p,backup/"finance.html")
with tempfile.NamedTemporaryFile(mode="w",dir=p.parent,delete=False) as f:
    f.write(updated)
    name=f.name
os.chmod(name,p.stat().st_mode & 0o777)
os.replace(name,p)
print("ASTI FULL WIDTH V13 OK")
print("Backup:",backup)
print("Only CSS changed. Browser verification required.")
