"""Wisburg adapter. The local collector uses a user-provided API credential."""
import json
import os
import re
from urllib.request import Request, urlopen
from datetime import date, timedelta
from .store import connect, now, put

URL = "https://mcp.wisburg.com/mcp"
SERIES = {
    "core_pce": ("核心 PCE","Core PCE","% 同比","ser_01M59K0JGS0SFPXRQMEXEVAFE8","yoy"),
    "payroll": ("非农就业","Nonfarm payrolls","千人 · 环比","ser_01M51EJYRD6DPNMT1WWE8KWNMX","change"),
    "unemployment": ("失业率","Unemployment","%","ser_01M5042RR96S5NQE63V339E66B","native"),
}

def feed_records(raw):
    for match in re.finditer(r"^\[(\d+)\] (.+)\n\s+date: (\S+)\n(?:[ \t]+([^\n]+))?",raw,re.M):
        key,title,published,summary=match.groups()
        yield "research",key,{"title":title,"date":published,"summary":summary or "",
                              "provider":"Wisburg","url":"https://wisburg.com/"},published


def release_records(raw):
    header = r"^### (\d{4}-\d{2}-\d{2})([^｜\n]*)｜([^\n]+)\n"
    for m in re.finditer(header,raw,re.M):
        d,time,title=m.groups()
        end=raw.find("\n### ",m.end())
        detail=raw[m.end():end if end>=0 else len(raw)]
        rows=[[f.strip() for f in line.strip("|").split("|")] for line in detail.splitlines()
              if line.startswith("| ") and "ser_" in line]
        yield "release",d+":"+title,{"date":d,"time":time.strip(),"title":title,"rows":rows,
                                    "provider":"Wisburg","url":"https://wisburg.com/"},None


def series_record(key, raw):
    zh,en,unit,series_id,measure=SERIES[key]
    points = []
    for d,v in re.findall(r"^\| (\d{4}-\d{2}) \| ([+\-−]?[\d,.]+)",raw,re.M):
        points.append([d,float(v.replace(",","").replace("−","-"))])
    if not points:
        raise ValueError("no points in Wisburg response")
    return "macro","wisburg_"+key,{"name":zh,"en":en,"unit":unit,"points":points,"series_id":series_id,
                                  "measure":measure,"provider":"Wisburg","url":"https://wisburg.com/"},None


class Client:
    def __init__(self, token):
        self.headers={"Content-Type":"application/json","Accept":"application/json, text/event-stream",
                      "Authorization":"Bearer "+token}
        self.next_id=0
        result=self.rpc("initialize",{"protocolVersion":"2025-03-26","capabilities":{},
                                      "clientInfo":{"name":"fed-dashboard","version":"1.0"}})
        self.headers["MCP-Protocol-Version"]=result["protocolVersion"]
        self.rpc("notifications/initialized",{},notification=True)

    def rpc(self, method, arguments, notification=False):
        body={"jsonrpc":"2.0","method":method,"params":arguments}
        if not notification:
            self.next_id+=1
            body["id"]=self.next_id
        with urlopen(Request(URL,data=json.dumps(body).encode(),headers=self.headers),timeout=20) as r:
            sid=r.headers.get("Mcp-Session-Id")
            if sid:
                self.headers["Mcp-Session-Id"]=sid
            if notification:
                return None
            if "text/event-stream" in r.headers.get("Content-Type",""):
                reply=next(json.loads(line[6:]) for line in r if line.startswith(b"data: "))
            else:
                reply=json.load(r)
        if "error" in reply or reply.get("result",{}).get("isError"):
            raise RuntimeError("Wisburg rejected the data request. Check account access and key.")
        return reply["result"]

    def call(self,name,**kwargs):
        result=self.rpc("tools/call",{"name":name,"arguments":kwargs})
        return "\n".join(x["text"] for x in result["content"] if x["type"]=="text")


def refresh():
    token=os.environ.get("WISBURG_API_KEY")
    with connect() as db:
        try:
            if not token:
                raise ValueError("后台更新需要 WISBURG_API_KEY。当前可使用已导入的智堡样本。")
            client=Client(token)
            records=[]
            for q in ("FOMC","点阵图","美联储"):
                records.extend(feed_records(client.call("list-feed",query=q,first=12)))
            today=date.today()
            records.extend(release_records(client.call("list-macro-release-calendar",region="US",min_importance=4,
                           **{"from": str(today-timedelta(days=21)), "to":str(today+timedelta(days=40)), "first":50})))
            for key,(_,_,_,series_id,measure) in SERIES.items():
                raw=client.call("list-macro-series-values",series_id=series_id,measure=measure,
                                **{"from":str(today-timedelta(days=380)),"to":str(today)})
                records.append(series_record(key,raw))
            if not records:
                raise ValueError("Wisburg returned no recognized records")
            count=sum(put(db,*record) for record in records)
            status,detail="ok",f"新增或更新 {count} 条"
        except Exception as exc:
            status,detail="partial",str(exc)
        db.execute("INSERT OR REPLACE INTO sync VALUES (?,?,?,?)",("智堡",now(),status,detail))
        print("智堡",detail,flush=True)
