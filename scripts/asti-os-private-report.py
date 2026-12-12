#!/usr/bin/env python3
"""ASTI private Telegram dashboard: read-only aggregate finance and public stock."""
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


def private_finance():
    """Fetch aggregate values only, for the confirmed private Telegram chat."""
    token = os.environ.get("TELEGRAM_BOT_TOKEN","")
    chat = os.environ.get("TELEGRAM_CHAT_ID","")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SERVICE_KEY") or os.environ.get("SUPABASE_SECRET_KEY")
    if not token or not chat or not key:
        raise ValueError("Private report configuration missing")
    if not chat.isdigit() or int(chat)<=0:
        raise ValueError("Private Telegram chat required")
    _, body = request("https://api.telegram.org/bot"+token+"/getChat",
                      {"Content-Type":"application/json"},json.dumps({"chat_id":chat}).encode())
    result=json.loads(body)
    if not result.get("ok") or result.get("result",{}).get("type")!="private" or str(result["result"].get("id"))!=chat:
        raise ValueError("Private Telegram chat required")
    headers={"apikey":key,"Content-Type":"application/json"}
    if not key.startswith("sb_"):
        headers["Authorization"]="Bearer "+key
    _, body=request(DB+"/rest/v1/rpc/asti_os_report_finance",headers,b"{}")
    data=json.loads(body)
    if not isinstance(data,dict) or not isinstance(data.get("periods"),dict) or not isinstance(data.get("days"),list) or not isinstance(data.get("investment"),dict):
        raise ValueError("Invalid finance response")
    if data["date"]!=datetime.datetime.now(ZoneInfo("Europe/Moscow")).date().isoformat():
        raise ValueError("Report date changed")
    for p in data["periods"].values():
        if not all(type(p.get(k)) is int for k in ("records","sale_records","cogs_records","sale","cogs","expense","purchase","shipping")):
            raise ValueError("Invalid aggregate")
    return data

def period_metrics(p):
    if not p or not p.get("records") or not (p["sale_records"] or p["cogs_records"] or p["expense"]):
        return None,None,None,None
    revenue=p["sale"] if p["sale_records"] else None
    expense=p["expense"]+p["cogs"]
    # No cost record for registered sales -> cannot estimate profit safely.
    net=None if p["sale_records"] and not p["cogs_records"] else p["sale"]-expense
    gross=None if net is None else p["sale"]-p["cogs"]
    return revenue,expense,net,gross

def rub_minor(n):
    if n is None:
        return "— ₽"
    sign="−" if n<0 else ""
    n=abs(n)
    return sign+f"{n//100:,}".replace(","," ")+(f",{n%100:02d}" if n%100 else "")+" ₽"


def render(rows, home, cat, stamp, finance=None):
    """Dark ASTI dashboard, matching the approved reference layout."""
    s = summary(rows)
    W,H = 1080,1660
    im = Image.new("RGB",(W,H),"#101113")
    d = ImageDraw.Draw(im)
    for y in range(H):
        f=y/H
        d.line((0,y,W,y),fill=(int(23-8*f),int(24-8*f),int(26-8*f)))
    ink, muted, cream, line = "#f4f2ee","#aaa9a7","#e8ddca","#3c3e40"
    def font(n,bold=False):
        return ImageFont.truetype(BOLD if bold else FONT,n)
    def txt(x,y,value,n=27,bold=False,color=ink,anchor=None):
        d.text((x,y),str(value),font=font(n,bold),fill=color,anchor=anchor)
    def fit(value,width,n=24,bold=False):
        value=" ".join(str(value).split())
        f=font(n,bold)
        if d.textlength(value,font=f)<=width:
            return value
        while value and d.textlength(value+"…",font=f)>width:
            value=value[:-1]
        return value+"…"
    def card(x,y,w,h):
        panel=Image.new("RGB",(w,h))
        pd=ImageDraw.Draw(panel)
        for i in range(h):
            t=i/max(h-1,1)
            pd.line((0,i,w,i),fill=(int(34-10*t),int(35-10*t),int(37-10*t)))
        mask=Image.new("L",(w,h),0)
        ImageDraw.Draw(mask).rounded_rectangle((0,0,w-1,h-1),radius=23,fill=255)
        im.paste(panel,(x,y),mask)
        d.rounded_rectangle((x,y,x+w-1,y+h-1),radius=23,outline=line,width=1)
    def hline(x,y,end):
        d.line((x,y,end,y),fill=line,width=1)
    def money(value):
        return f"{value:,}".replace(","," ")+" ₽"
    # Header: horizontal brand lockup, report and date.
    txt(72,40,"A S T I",49,True,cream)
    d.line((281,39,281,102),fill="#747473",width=1)
    txt(311,41,"Ежедневный отчёт",30)
    txt(311,79,"Аналитика магазина",22,color=muted)
    parts=stamp.split("·")
    txt(1034,42,parts[0].strip(),25,True,anchor="ra")
    txt(1034,80,parts[-1].strip(),21,color=muted,anchor="ra")
    periods=finance['periods'] if finance else {}
    today=periods.get('today'); month=periods.get('month'); yesterday=periods.get('yesterday')
    revenue,expense,net,gross=period_metrics(today)
    mr,me,mn,mg=period_metrics(month)
    yr,ye,yn,yg=period_metrics(yesterday)
    # Finance is available only in the verified private chat.
    card(35,132,1010,202)
    txt(76,155,"Чистая прибыль",32,True)
    txt(76,207,fit(rub_minor(net),530,61,True),61,True,cream)
    txt(76,293,"Расчётная прибыль по журналу" if net is not None else "Нет полных финансовых записей",23,color=muted)
    # Keep the right side visually quiet instead of drawing a fictional trend.
    txt(654,172,"Выручка за месяц",19,color=muted)
    txt(1008,200,fit(rub_minor(mr),345,28,True),28,True,cream,anchor="ra")
    hline(654,238,1008)
    txt(654,252,"Чистая прибыль за месяц",19,color=muted)
    txt(1008,278,fit(rub_minor(mn),345,28,True),28,True,cream,anchor="ra")
    # Three KPI cards, in the same position as the reference.
    for i,(label,value,sub) in enumerate([
        ("Выручка",rub_minor(revenue),"Оплаченные продажи"),
        ("Расходы",rub_minor(expense),"Себестоимость + прочие"),
        ("Валовая прибыль",rub_minor(gross),"До прочих расходов")]):
        x=35+i*342
        card(x,352,326,142)
        txt(x+29,371,label,25,True)
        txt(x+29,413,fit(value,270,33,True),33,True,cream)
        txt(x+29,463,fit(sub,270,18),18,color=muted)
    # Real calendar axis; no fabricated line or points.
    card(35,513,1010,320)
    txt(75,537,"Динамика продаж",31,True)
    txt(75,580,"За последние 7 дней",23,color=muted)
    d.rounded_rectangle((819,540,1005,581),radius=15,fill="#363739",outline=line)
    txt(912,548,"Выручка",21,color=cream,anchor="ma")
    left,right,top,bottom=128,1000,637,773
    for j in range(5):
        hline(left,top+j*34,right)
    for j in range(7):
        x=left+round((right-left)*j/6)
        d.line((x,top,x,bottom),fill="#303234",width=1)
        day=datetime.datetime.now(ZoneInfo("Europe/Moscow")).date()-datetime.timedelta(days=6-j)
        txt(x,788,day.strftime("%d.%m"),19,color=muted,anchor="ma")
    history={r["day"]:r["sale"] for r in finance["days"] if r.get("sale_records",0)>0 and type(r.get("sale")) is int} if finance else {}
    dates=[(datetime.datetime.now(ZoneInfo("Europe/Moscow")).date()-datetime.timedelta(days=6-j)).isoformat() for j in range(7)]
    values=[history.get(day) for day in dates]
    actual=[v for v in values if v is not None]
    if actual:
        lo=min(0,min(actual));hi=max(0,max(actual))
        if hi==lo: hi=lo+100
        prev=None
        for j,v in enumerate(values):
            if v is None:
                prev=None
                continue
            x=left+round((right-left)*j/6); y=bottom-round((bottom-top)*(v-lo)/(hi-lo))
            if prev is not None: d.line((prev[0],prev[1],x,y),fill=cream,width=3)
            d.ellipse((x-5,y-5,x+5,y+5),fill=cream)
            txt(x,min(bottom-24,max(top-25,y-24)),rub_minor(v),15,color=cream,anchor="ma")
            prev=(x,y)
    else:
        d.rounded_rectangle((338,679,788,731),radius=15,fill="#252729",outline=line)
        txt(563,693,"Нет записей о продажах" if finance is not None else "Финансы недоступны",22,color=muted,anchor="ma")
    # Inventory donut uses the actual share of low-stock cards.
    card(35,852,516,391)
    card(568,852,477,391)
    txt(67,875,"Остатки на складе",29,True)
    txt(67,916,"Текущее состояние ассортимента",20,color=muted)
    donut=(65,970,299,1204)
    d.ellipse(donut,outline="#444648",width=24)
    if s and s["cards"] and s["low"]:
        end=-90+360*len(s["low"])/s["cards"]
        d.arc(donut,-90,end,fill=cream,width=24)
    txt(182,1031,s["units"] if s is not None else "—",52,True,anchor="ma")
    txt(182,1096,"шт. на складе",20,color=muted,anchor="ma")
    txt(182,1133,(f'{len(s["low"])/s["cards"]:.0%} мало' if s and s["cards"] else "—"),21,color=cream,anchor="ma")
    d.line((320,970,320,1206),fill=line,width=1)
    for j,(label,value) in enumerate([
        ("Активных карточек",s["cards"] if s is not None else "—"),
        ("Единиц товара",s["units"] if s is not None else "—"),
        ("Низкий остаток",len(s["low"]) if s is not None else "—")]):
        y=970+j*79
        txt(344,y,value,33,True,cream if j==2 else ink)
        txt(344,y+39,label,17,color=muted)
        if j<2:
            hline(344,y+69,525)
    txt(595,875,"Требуют пополнения",26,True)
    txt(595,916,"Позиции с остатком 1–2 шт.",20,color=muted)
    low=s["low"] if s is not None else []
    if not low:
        txt(595,982,"Данные недоступны" if s is None else "Нет таких позиций",23,color=muted)
    for j,r in enumerate(low[:5]):
        y=972+j*46
        txt(595,y,fit(r["name"],342,21),21)
        txt(1020,y,str(r["stock"])+" шт.",21,color=cream,anchor="ra")
        hline(595,y+35,1020)
    if len(low)>5:
        txt(595,1210,"Ещё "+str(len(low)-5)+" позиций в панели",18,color=muted)
    # Day summary and actual service status.
    card(35,1262,1010,143)
    txt(67,1286,"Итоги дня",30,True)
    txt(67,1328,"Ключевые задачи",21,color=muted)
    d.line((312,1283,312,1383),fill=line,width=1)
    msg=("Склад: данные недоступны." if s is None else
         str(len(low))+" карточек с остатком 1–2 шт.")
    txt(342,1284,msg,24)
    txt(342,1320,"Проверить спрос и согласовать закупки." if low else "Проверить состояние склада.",21,color=muted)
    txt(342,1358,"Магазин: "+("OK" if home else "не подтверждён")+"  ·  Каталог: "+("OK" if cat else "не подтверждён"),19,color=cream)
    card(35,1423,1010,182)
    txt(65,1442,"Вложения партнёров",27,True)
    inv=finance["investment"] if finance else {}
    txt(65,1485,"Тимур",21,color=muted)
    txt(65,1521,fit(rub_minor(inv.get("timur") if inv.get("records") else None),280,31,True),31,True,cream)
    txt(375,1485,"Саид",21,color=muted)
    txt(375,1521,fit(rub_minor(inv.get("said") if inv.get("records") else None),280,31,True),31,True,cream)
    txt(685,1485,"Чистая маржа",21,color=muted)
    m=f"{net/revenue:.1%}" if net is not None and revenue and revenue>0 else "—"
    txt(685,1521,m,31,True,cream)
    delta=net-yn if net is not None and yn is not None else None
    txt(65,1572,"Ко вчера: "+rub_minor(delta) if delta is not None else "Сравнение: недостаточно записей",19,color=muted)
    txt(35,1624,"ASTI OS  /  Внутренний отчёт",19,color=muted)
    txt(1045,1624,"Склад: "+("подключён" if s is not None else "недоступен"),19,color=muted,anchor="ra")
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
        "protect_content":"true",
        "caption":"ASTI · Ежедневный отчёт\n"+stamp+"\nРасчётные показатели по внесённым операциям.",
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
            assert im.size==(1080,1660)
        sample={"periods":{"today":{"records":3,"sale_records":1,"cogs_records":1,"sale":450000,"cogs":190000,"expense":50000,"purchase":0,"shipping":0}},"days":[],"investment":{"records":1,"timur":100000,"said":0}}
        assert period_metrics(sample["periods"]["today"])==(450000,240000,210000,260000)
        assert period_metrics({**sample["periods"]["today"],"cogs_records":0})[2] is None
        assert Image.open(io.BytesIO(render(rows,True,True,stamp,sample))).size==(1080,1660)
        print("REPORT SELF-TEST OK")
        return
    try:
        rows=catalog()
    except Exception:
        rows=None
    home, cat=check("/"),check("/catalog.html")
    finance=None
    if "--send" in sys.argv:
        try:
            finance=private_finance()
            print("FINANCE CONNECTED (private chat)")
        except Exception:
            print("FINANCE UNAVAILABLE: check private chat and server key")
            if "--require-finance" in sys.argv:
                sys.exit(2)
            print("Sending inventory only")
    png=render(rows,home,cat,stamp,finance)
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
