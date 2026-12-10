"""Local web server. Data mutations require a same-origin session token."""
import json
import secrets
import sys
import threading
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from .analytics import analyze, communication_risks, diff, index
from .sources import et
from .store import ROOT, connect, put, read
from .update import update

TOKEN=secrets.token_urlsafe(32)
REFRESH=threading.Lock()
WRITABLE={"scenario","reference","forecast","config","market","speech"}
RESTORABLE={"scenario","reference","forecast","config"}


def refresh_all(backfill=False):
    if REFRESH.acquire(blocking=False):
        try:
            update(backfill)
        finally:
            REFRESH.release()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=ROOT/"web",**kwargs)

    def send_data(self,value,status=200):
        data=json.dumps(value,ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        request=urlparse(self.path)
        try:
            if request.path=="/api/state":
                q=parse_qs(request.query)
                with connect() as db:
                    value=read(db,q.get("as_of",[None])[0])
                    value["edits"]=[dict(r) for r in db.execute(
                        "SELECT id,kind,key,observed_at FROM revisions "
                        "WHERE kind IN ('scenario','reference','forecast','config') "
                        "ORDER BY id DESC LIMIT 50")] if not value["as_of"] else []
                for row in value["statement"]:
                    row["published_at"]=et(row["date"])
                overrides={x.get("target"):x for x in value["config"] if "target" in x}
                value["speech"]=[r for r in value["speech"] if r.get("date","")[:4]>="2000"]
                for row in value["speech"]:
                    row["evidence"]=analyze(row)
                    if row["id"] in overrides:
                        row["override"]=overrides[row["id"]]["score"]
                config=next((x for x in value["config"] if x["id"]=="index"),{})
                value.update(config_index=config,index=index(value["speech"],value["member"],config),
                             token=TOKEN,refreshing=REFRESH.locked(),risks=communication_risks(value["speech"],value["member"]))
                for kind in ("statement","minutes","speech"):
                    for row in value[kind]:
                        row.pop("paragraphs",None)
                self.send_data(value)
                return
            if request.path=="/api/diff":
                q=parse_qs(request.query)
                with connect() as db:
                    state=read(db,q.get("as_of",[None])[0])
                rows={r["id"]:r for r in state["statement"]}
                self.send_data(diff(rows[q["a"][0]]["paragraphs"],rows[q["b"][0]]["paragraphs"]))
                return
            if request.path=="/api/minutes":
                q=parse_qs(request.query)
                with connect() as db:
                    state=read(db,q.get("as_of",[None])[0])
                row=next(x for x in state["minutes"] if x["id"]==q["id"][0])
                self.send_data(analyze(row,minutes=True))
                return
            super().do_GET()
        except (ValueError,KeyError,StopIteration,IndexError):
            self.send_data({"error":"记录不存在或请求参数无效"},400)

    def do_POST(self):
        port=self.server.server_port
        allowed={f"http://127.0.0.1:{port}",f"http://localhost:{port}"}
        if self.headers.get("Origin") not in allowed or not secrets.compare_digest(self.headers.get("X-Fed-Token",""),TOKEN):
            self.send_data({"error":"无效的本地会话"},403)
            return
        if self.path=="/api/refresh":
            threading.Thread(target=refresh_all,daemon=True).start()
            self.send_data({"ok":True},202)
            return
        if self.path not in ("/api/edit","/api/restore"):
            self.send_data({"error":"未知操作"},404)
            return
        try:
            n=int(self.headers.get("Content-Length","0"))
            if not 0<n<512_000: raise ValueError("请求大小无效")
            request=json.loads(self.rfile.read(n))
            if self.path=="/api/restore":
                with connect() as db:
                    row=db.execute("SELECT kind,key,payload FROM revisions WHERE id=?",(int(request["id"]),)).fetchone()
                    if not row or row["kind"] not in RESTORABLE:
                        raise ValueError("没有可恢复的记录")
                    put(db,row["kind"],row["key"],json.loads(row["payload"]))
                self.send_data({"ok":True})
                return
            kind,key,payload=request["kind"],str(request["key"]).strip(),request["payload"]
            if kind not in WRITABLE or not key or len(key)>400 or not isinstance(payload,dict):
                raise ValueError("字段无效")
            if kind=="config" and key=="index":
                if not (1<=payload["half_life"]<=365 and 1<=payload["window"]<=365):
                    raise ValueError("半衰期与窗口须为 1–365 天")
            if kind=="config" and "target" in payload and not -1<=payload["score"]<=1:
                raise ValueError("分数须在 −1 到 +1 之间")
            if kind=="speech":
                if not payload["title"].strip() or not payload["url"].startswith("https://") or not payload["paragraphs"]:
                    raise ValueError("讲话需要标题、来源与正文")
                with connect() as db:
                    if payload["member"] not in {m["id"] for m in read(db)["member"]}:
                        raise ValueError("官员记录不存在")
            if kind=="forecast":
                if not payload["firm"].strip() or not payload["horizon"].strip() or not payload["call"].strip() or not payload["url"].startswith("https://"):
                    raise ValueError("预测需要机构、期限、观点与 HTTPS 来源")
            if kind=="market":
                date.fromisoformat(payload["meeting"])
                date.fromisoformat(payload["date"])
                probs=[payload[k] for k in ("hike","hold","cut")]
                if any(not 0<=n<=100 for n in probs) or abs(sum(probs)-100)>.11 or not payload["url"].startswith("https://"):
                    raise ValueError("概率须在 0–100 之间，合计 100%，并附 HTTPS 来源")
            if kind=="reference" and not payload.get("deleted"):
                date.fromisoformat(payload["date"])
                if not isinstance(payload["value"],(int,float)) or not payload["url"].startswith("https://"):
                    raise ValueError("请填写有效数值和 HTTPS 来源")
            if kind=="scenario" and not payload.get("deleted"):
                if not all(isinstance(v,(int,float)) and -10<=v<=25 for v in payload["rates"].values()):
                    raise ValueError("情景利率超出有效范围")
            with connect() as db:
                put(db,kind,key,payload)
            self.send_data({"ok":True})
        except (ValueError,KeyError,TypeError,AttributeError,OverflowError) as exc:
            self.send_data({"error":str(exc)},400)


if __name__=="__main__":
    port=int(sys.argv[1]) if len(sys.argv)>1 else 8766
    print(f"Fed dashboard · http://127.0.0.1:{port}",flush=True)
    ThreadingHTTPServer(("127.0.0.1",port),Handler).serve_forever()
