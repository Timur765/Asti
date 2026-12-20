"""Private Reels queue. Run behind an authenticated HTTPS reverse proxy."""
import json, os, re, secrets, sqlite3, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

DB = os.getenv('QUEUE_DB', 'reels.sqlite')
ACCOUNT = os.getenv('IG_USERNAME','').lower().lstrip('@')
TOKEN = os.getenv('IG_TOKEN','')
VERSION = os.getenv('GRAPH_VERSION','')
ACTIVE = bool(ACCOUNT and TOKEN and re.fullmatch(r'v\d+\.\d+',VERSION) and os.getenv('ENABLE_POSTS')=='yes')
def db():
    conn=sqlite3.connect(DB)
    conn.row_factory=sqlite3.Row
    return conn

def init():
    with db() as c:
        c.execute('CREATE TABLE IF NOT EXISTS reels(id TEXT PRIMARY KEY, video TEXT, caption TEXT, due INTEGER, state TEXT, account TEXT, ref TEXT)')
        c.execute("UPDATE reels SET state='check' WHERE state='sending'")

def graph(path, post=False, **params):
    url='https://graph.instagram.com/'+VERSION+'/'+path
    body=urlencode(params)
    req=Request(url if post else url+'?'+body, data=body.encode() if post else None,
                headers={'Authorization':'Bearer '+TOKEN})
    with urlopen(req,timeout=40) as res:
        return json.load(res)

def tick():
    if not ACTIVE: return
    now=int(time.time())
    with db() as c:
        c.execute("UPDATE reels SET state='expired' WHERE state='queued' AND due<?",(now-900,))
        row=c.execute("SELECT * FROM reels WHERE state='queued' AND account=? AND due<=? ORDER BY due LIMIT 1",(ACCOUNT,now)).fetchone()
        if not row: return
        c.execute("UPDATE reels SET state='sending' WHERE id=?",(row['id'],))
    ref=''
    state='failed'
    try:
        me=graph('me',fields='user_id,username')
        if me['username'].lower()!=ACCOUNT: raise ValueError()
        uid=str(int(me['user_id']))
        ref=graph(uid+'/media',True,media_type='REELS',video_url=row['video'],caption=row['caption'])['id']
        for _ in range(10):
            time.sleep(30)
            status=graph(ref,fields='status_code')['status_code']
            if status=='FINISHED': break
            if status!='IN_PROGRESS': raise ValueError()
        else: raise TimeoutError()
        state='check'  # ambiguous network failures must never trigger automatic retries
        ref=graph(uid+'/media_publish',True,creation_id=ref)['id']
        state='published'
    except Exception as exc:
        print(row['id'],type(exc).__name__,flush=True)
    with db() as c:
        c.execute('UPDATE reels SET state=?,ref=? WHERE id=?',(state,ref,row['id']))

def worker():
    while True:
        tick()
        time.sleep(15)

def change(x):
    with db() as c:
        if x['action']=='add':
            video=x['video'].strip()
            caption=x['caption'].strip()
            due=int(x['due'])
            if urlsplit(video).scheme!='https' or not urlsplit(video).hostname or len(video)>4096 or not 0<len(caption)<=2200 or not 0<due<4102444800: raise ValueError()
            c.execute("INSERT INTO reels VALUES(?,?,?,?,'draft',?,'')",(secrets.token_hex(12),video,caption,due,ACCOUNT))
            return
        if x['action']=='queue' and ACTIVE and x['account']==ACCOUNT:
            result=c.execute("UPDATE reels SET state='queued',account=? WHERE id=? AND state='draft' AND due>? AND account IN ('',?)",(ACCOUNT,x['id'],time.time(),ACCOUNT))
        elif x['action']=='cancel':
            result=c.execute("UPDATE reels SET state='draft' WHERE id=? AND state='queued'",(x['id'],))
        elif x['action']=='delete':
            result=c.execute("DELETE FROM reels WHERE id=? AND state='draft'",(x['id'],))
        else: raise ValueError()
        if not result.rowcount: raise ValueError()

class Handler(BaseHTTPRequestHandler):
    def reply(self,data,kind='application/json',code=200):
        self.send_response(code)
        self.send_header('Content-Type',kind+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.path=='/marketing/api':
            with db() as c:
                rows=[dict(r) for r in c.execute('SELECT * FROM reels ORDER BY due')]
            return self.reply(json.dumps(dict(active=ACTIVE,account=ACCOUNT,rows=rows)).encode())
        page={'/marketing/':('index.html','text/html'),'/marketing/app.js':('app.js','text/javascript')}.get(self.path)
        if not page: return self.send_error(404)
        self.reply(Path(__file__).with_name(page[0]).read_bytes(),page[1])
    def do_POST(self):
        if self.path!='/marketing/api' or self.headers.get('X-Asti')!='reels': return self.send_error(403)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=32768: raise ValueError()
            change(json.loads(self.rfile.read(n)))
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
            return self.reply(b'{}',code=400)
        self.reply(b'{}')

if __name__=='__main__':
    os.umask(0o077)
    init()
    server=ThreadingHTTPServer(('127.0.0.1',8765),Handler)
    threading.Thread(target=worker,daemon=True).start()
    server.serve_forever()
