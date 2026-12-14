#!/usr/bin/env python3
"""ASTI daily Telegram card. Public inventory only; never reads private finance."""
import os, sys, json, io, uuid, datetime, urllib.request, urllib.parse
from collections import Counter
from zoneinfo import ZoneInfo
from PIL import Image, ImageDraw, ImageFont

BASE = "https://asti-shop.ru"
DB = "https://vmxpylqftsjyzlavoqfj.supabase.co"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
BG, WHITE, INK, MUTED, GREEN, SOFT, LINE = "#f0f3f2", "#ffffff", "#17201e", "#65716c", "#216a49", "#e0eee6", "#dce3df"

def request(url, headers=None, data=None, timeout=15):
    req = urllib.request.Request(url, headers=headers or {}, data=data)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.status, response.read(8 * 1024 * 1024)

def check(path):
    try:
        status, content = request(BASE + path)
        return status == 200 and b"asti" in content.lower()
    except Exception:
        return False

def catalog():
    key = os.environ.get("SUPABASE_ANON_KEY", "")
    if not key or key.startswith("sb_secret_"):
        raise ValueError("Missing public key")
    headers = {"apikey": key}
    if not key.startswith("sb_"):
        headers["Authorization"] = "Bearer " + key
    rows = []
    for offset in range(0, 100000, 200):
        query = urllib.parse.urlencode(dict(select="id,name,category,stock,price", is_published="eq.true", status="eq.in_stock", stock="gt.0", order="id.asc", limit=200, offset=offset))
        _, body = request(DB + "/rest/v1/products?" + query, headers)
        batch = json.loads(body)
        if not isinstance(batch, list) or not all(isinstance(r.get("name"), str) and type(r.get("stock")) is int and r["stock"] > 0 for r in batch):
            raise ValueError("Invalid catalog")
        rows.extend(batch)
        if len(batch) < 200:
            return rows
    raise ValueError("Incomplete catalog")

def summary(rows):
    if rows is None:
        return None
    low = sorted((r for r in rows if r["stock"] <= 2), key=lambda r: (r["stock"], r["name"]))
    priced = [r for r in rows if type(r.get("price")) is int and r["price"] >= 0]
    return dict(cards=len(rows), units=sum(r["stock"] for r in rows), low=low,
                retail=sum(r["price"] * r["stock"] for r in priced),
                unpriced=len(rows)-len(priced), categories=Counter(str(r.get("category") or "Без категории") for r in rows))

def render(rows, home, cat, stamp):
    s = summary(rows)
    im = Image.new("RGB", (1080, 1460), BG)
    d = ImageDraw.Draw(im)
    def font(n, bold=False):
        return ImageFont.truetype(BOLD if bold else FONT, n)
    def txt(x, y, value, n=28, bold=False, color=INK, anchor=None):
        d.text((x,y), str(value), font=font(n,bold), fill=color, anchor=anchor)
    def fit(value, width, n=27):
        value = " ".join(str(value).split())
        f = font(n)
        if d.textlength(value, font=f) <= width:
            return value
        while value and d.textlength(value+"…",font=f)>width:
            value = value[:-1]
        return value+"…"
    def box(x,y,w,h,fill=WHITE):
        d.rounded_rectangle((x,y,x+w,y+h),radius=26,fill=fill)
    def number(n):
        return f"{n:,}".replace(",", " ")
    txt(44,40,"A S T I",52,True)
    txt(1036,54,stamp,23,color=MUTED,anchor="ra")
    txt(44,115,"Ежедневный отчёт",38,True)
    txt(44,165,"Аналитика магазина · ASTI OS",25,color=MUTED)

    box(44,220,992,215,SOFT)
    txt(76,248,"Розничная стоимость остатков",29,True)
    val = "—" if s is None else number(s["retail"])+" ₽"
    txt(76,301,val,62,True,GREEN)
    txt(76,388,"Не выручка и не прибыль" if s is None or not s["unpriced"] else "Без цены: "+str(s["unpriced"])+" карточек · сумма неполная",23,color=MUTED)
    for i,(label,v) in enumerate([("Карточек",s["cards"] if s else "—"),("Единиц товара",s["units"] if s else "—"),("Низкий остаток",len(s["low"]) if s else "—")]):
        x=44+i*337
        box(x,455,318,138)
        txt(x+22,478,label,23,color=MUTED)
        txt(x+22,517,v,45,True,GREEN if i==2 else INK)

    box(44,613,992,203)
    txt(76,637,"Состояние склада",30,True)
    ratio = len(s["low"])/s["cards"] if s and s["cards"] else 0
    txt(76,684,("—" if s is None else f"{ratio:.0%}")+" · карточек с остатком 1–2 шт.",26,color=MUTED)
    d.rounded_rectangle((76,733,1004,752),radius=9,fill=LINE)
    if ratio>0:
        d.rounded_rectangle((76,733,76+max(19,round(928*ratio)),752),radius=9,fill="#739b83")
    txt(76,769,"Доля низких остатков, не прогноз спроса",22,color=MUTED)

    box(44,836,992,348)
    txt(76,860,"Заканчиваются",32,True)
    low = s["low"] if s is not None else []
    if s is None:
        txt(76,927,"Данные склада недоступны",27,color=MUTED)
    elif not low:
        txt(76,927,"Нет карточек с остатком 1–2 шт.",27,color=MUTED)
    for i,r in enumerate(low[:5]):
        y=917+i*42
        txt(76,y,fit(r["name"],790,26),26)
        txt(1004,y,str(r["stock"])+" шт.",26,True,anchor="ra")
        d.line((76,y+35,1004,y+35),fill=LINE,width=1)
    if len(low)>5:
        txt(76,1143,"Ещё "+str(len(low)-5)+" позиций — в ASTI OS",22,color=MUTED)

    box(44,1204,992,196)
    txt(76,1227,"Состояние системы",29,True)
    for i,(label,ok) in enumerate([("Магазин",home),("Каталог",cat),("Данные склада",s is not None)]):
        y=1273+i*37
        txt(76,y,label,24)
        txt(1004,y,"Работает" if ok else "Не подтверждено",24,True,GREEN if ok else "#ac4e38",anchor="ra")
    txt(44,1420,"Финансы и динамика продаж — в защищённой панели",23,color=MUTED)
    out=io.BytesIO()
    im.save(out,format="PNG",optimize=True)
    return out.getvalue()

def send(png, stamp):
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "")
    chat = os.environ.get("TELEGRAM_CHAT_ID", "")
    if not token or not chat:
        raise ValueError("Telegram config missing")
    boundary = "ASTI"+uuid.uuid4().hex
    fields = {
        "chat_id":chat,
        "caption":"ASTI · Ежедневный отчёт\n"+stamp+"\nФинансовые данные доступны после входа.",
        "reply_markup":json.dumps({"inline_keyboard":[[{"text":"ASTI OS","url":BASE+"/asti-os/finance.html"}],[{"text":"Склад","url":BASE+"/asti-os/stock.html"},{"text":"Каталог","url":BASE+"/catalog.html"}]]},ensure_ascii=False)
    }
    parts=[]
    for k,v in fields.items():
        parts.append(("--"+boundary+"\r\nContent-Disposition: form-data; name=\""+k+"\"\r\n\r\n"+v+"\r\n").encode())
    parts.append(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"asti-report.png\"\r\nContent-Type: image/png\r\n\r\n").encode()+png+b"\r\n")
    parts.append(("--"+boundary+"--\r\n").encode())
    _, body=request("https://api.telegram.org/bot"+token+"/sendPhoto",{"Content-Type":"multipart/form-data; boundary="+boundary},b"".join(parts),30)
    if not json.loads(body).get("ok"):
        raise ValueError("Telegram rejected report")

def main():
    stamp=datetime.datetime.now(ZoneInfo("Europe/Moscow")).strftime("%d.%m.%Y  ·  %H:%M МСК")
    if "--self-test" in sys.argv:
        rows=[dict(name="Брюки Straight Black",stock=1,price=3000,category="Брюки"),dict(name="Куртка",stock=4,price=5000,category="Куртки")]
        s=summary(rows)
        assert s["cards"]==2 and s["units"]==5 and s["retail"]==23000 and len(s["low"])==1
        for items in (rows,[],None):
            im=Image.open(io.BytesIO(render(items,True,False,stamp)))
            assert im.size==(1080,1460)
        print("REPORT SELF-TEST OK")
        return
    try:
        rows=catalog()
    except Exception:
        rows=None
    home, cat=check("/"),check("/catalog.html")
    png=render(rows,home,cat,stamp)
    if "--send" in sys.argv:
        send(png,stamp)
        print("TELEGRAM PHOTO SENT")
    else:
        print("REPORT RENDER OK (not sent)")
    if rows is None or not home or not cat:
        sys.exit(1)

if __name__=="__main__":
    try:
        main()
    except Exception:
        print("ASTI report: rendering or delivery failed",file=sys.stderr)
        sys.exit(2)
