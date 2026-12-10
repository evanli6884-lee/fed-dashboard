"""Public official sources and replaceable source adapters."""
import calendar
import csv
from io import BytesIO
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin
from urllib.request import Request, urlopen
from xml.etree import ElementTree

from bs4 import BeautifulSoup
from pypdf import PdfReader

from .store import connect, now, put
from zoneinfo import ZoneInfo

FED = "https://www.federalreserve.gov"
FOMC = FED + "/monetarypolicy/"
ET = ZoneInfo("America/New_York")
REGIONAL = {
    "Boston": ("Susan M. Collins", "柯林斯"), "New York": ("John C. Williams", "威廉姆斯"),
    "Philadelphia": ("Anna Paulson", "保尔森"), "Cleveland": ("Beth M. Hammack", "哈马克"),
    "Richmond": ("Thomas I. Barkin", "巴尔金"), "Atlanta": ("Cheryl Venable", "维纳布尔"),
    "Chicago": ("Austan D. Goolsbee", "古尔斯比"), "St. Louis": ("Alberto G. Musalem", "穆萨莱姆"),
    "Minneapolis": ("Neel Kashkari", "卡什卡利"), "Kansas City": ("Jeffrey R. Schmid", "施密德"),
    "Dallas": ("Lorie K. Logan", "洛根"), "San Francisco": ("Mary C. Daly", "戴利"),
}
ZH = {"warsh": "沃什", "powell": "鲍威尔", "barr": "巴尔", "bowman": "鲍曼",
      "cook": "库克", "jefferson": "杰斐逊", "waller": "沃勒"}
ROTATION = [
    ["Cleveland", "Boston", "St. Louis", "Kansas City"],
    ["Chicago", "Philadelphia", "Dallas", "Minneapolis"],
    ["Cleveland", "Richmond", "Atlanta", "San Francisco"],
    ["Chicago", "Richmond", "Atlanta", "San Francisco"],
]
FRED = {
    "DGS2": ("2 年期美债", "2Y Treasury", "%", 1),
    "DGS10": ("10 年期美债", "10Y Treasury", "%", 1),
    "SOFR": ("SOFR", "SOFR", "%", 1), "EFFR": ("EFFR", "EFFR", "%", 1),
    "IORB": ("IORB", "IORB", "%", 1), "WALCL": ("美联储总资产", "Fed assets", "十亿美元", .001),
    "WRESBAL": ("银行准备金", "Reserve balances", "十亿美元", .001),
    "RRPONTSYD": ("隔夜逆回购", "Overnight RRP", "十亿美元", 1),
    "WTREGEN": ("财政部一般账户", "Treasury General Account", "十亿美元", .001),
}
MACRO = {
    "PCEPILFE": ("核心 PCE", "Core PCE", "% 同比", "yoy"),
    "PCEPI": ("PCE", "PCE", "% 同比", "yoy"),
    "CPILFESL": ("核心 CPI", "Core CPI", "% 同比", "yoy"),
    "CPIAUCSL": ("CPI", "CPI", "% 同比", "yoy"),
    "PAYEMS": ("非农就业", "Nonfarm payrolls", "千人 · 环比", "change"),
    "UNRATE": ("失业率", "Unemployment", "%", "native"),
    "ICSA": ("初请失业金", "Initial claims", "人", "native"),
    "JTSJOL": ("职位空缺", "Job openings", "千个", "native"),
}

def fetch(url):
    request = Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "*/*"})
    with urlopen(request, timeout=16) as response:
        return response.read()


def soup(url):
    return BeautifulSoup(fetch(url), "html.parser")


def clean(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True))


def et(date_str, hour=14):
    return datetime.fromisoformat(date_str).replace(hour=hour, tzinfo=ET).isoformat()


def date_url(url):
    key = re.search(r"(20\d{6})", url).group(1)
    return f"{key[:4]}-{key[4:6]}-{key[6:]}"


def meetings():
    url = FOMC + "fomccalendars.htm"
    page = soup(url)
    for row in page.select(".fomc-meeting"):
        heading = row.find_previous("h4")
        month_el = row.select_one(".fomc-meeting__month")
        date_el = row.select_one(".fomc-meeting__date")
        year_match = re.search(r"(20\d{2}) FOMC Meetings", clean(heading)) if heading else None
        if not (year_match and month_el and date_el):
            continue
        month_name, days = clean(month_el), clean(date_el)
        match = re.fullmatch(r"(\d{1,2})\s*(?:[-–]\s*(\d{1,2}))?\s*\*?", days)
        if not match:
            continue
        month_names = re.findall(r"[A-Za-z]+", month_name)
        month_ids = [next((i for i in range(1, 13) if calendar.month_name[i].lower().startswith(m.lower())), 0)
                     for m in month_names]
        try:
            year = int(year_match[1])
            start = date(year, month_ids[0], int(match[1]))
            end = date(year, month_ids[-1], int(match[2] or match[1]))
        except (ValueError, IndexError):
            continue
        item = {"start": str(start), "end": str(end), "url": url,
                "strategy": "Monetary Policy Strategy Meeting" in clean(row)}
        for a in row.select("a[href]"):
            link = urljoin(FED, a["href"])
            for field, pattern in {"statement": r"monetary20\d{6}a\.htm$", "minutes": r"fomcminutes20\d{6}\.htm$",
                                   "sep": r"fomcprojtabl20\d{6}\.htm$", "conference": r"fomcpres[s]?conf20\d{6}\.htm$"}.items():
                if re.search(pattern, link):
                    item[field] = link
        released = re.search(r"Released\s+(\w+ \d{1,2}, \d{4})", clean(row))
        if released:
            item["minutes_date"] = str(datetime.strptime(released[1], "%B %d, %Y").date())
        # Default communications window. Exceptional start dates can be corrected upstream.
        start_day = start - timedelta(days=(start.weekday()-5) % 7 + 7)
        item["blackout"] = str(start_day)
        item["blackout_end"] = str(end + timedelta(days=1))
        yield "meeting", str(end), item, None


def paragraphs(page):
    return [clean(p) for p in page.select("#article p") if clean(p) and
            not re.match(r"For (release|media inquiries)|Implementation Note issued", clean(p), re.I)]


def number(value):
    tokens = value.replace("-", " ").split()
    return sum(float(v.split("/")[0])/float(v.split("/")[1]) if "/" in v else float(v) for v in tokens)


def statement(url):
    d = date_url(url)
    body = paragraphs(soup(url))
    body = [p for p in body if p != datetime.fromisoformat(d).strftime("%B %d, %Y")]
    if not body or len(" ".join(body)) < 200:
        raise ValueError("statement body missing")
    match = re.search(r"(\d+)\s*[-–—]\s*(\d+)\s+vote", " ".join(body), re.I)
    vote_paragraphs = [p for p in body if re.match(r"Voting (?:for|against)", p, re.I)]
    for_part = next((re.split(r"Voting against",p,flags=re.I)[0] for p in vote_paragraphs if p.lower().startswith("voting for")), "")
    dissent = ["Voting against"+p.split("Voting against",1)[-1] for p in vote_paragraphs if "voting against" in p.lower()]
    def count_names(text):
        text=re.sub(r", (?:Vice Chair|Chair(?:man)?)\b","",text)
        return len([x for x in re.split(r"[;,]|\band\b",text) if x.strip(" .")])
    votes=[int(match[1]),int(match[2])] if match else None
    if votes is None and for_part:
        names=re.split(r"\b(?:were|was)\b",for_part,maxsplit=1)[-1]
        against=[]
        if dissent:
            against=[m[1] for m in re.finditer(r"(?:\bwere?\b|\bwas\b|;\s+and)\s+(.+?),\s+who\b",dissent[0])]
        if not dissent or against:
            votes=[count_names(names),sum(count_names(n) for n in against)]
    range_match = next((m for p in body if (m := re.search(
        r"(\d+(?:\.\d+|[ -]\d+/\d+)?)\s+(?:to|[-–])\s+(\d+(?:\.\d+|[ -]\d+/\d+)?)\s*(?:percent|%)", p, re.I))
        and "target range" in p.lower()), None)
    action = next((m[1].lower() for p in body if (m := re.search(r"\b(raise|lower|maintain|keep|reduce|increase)\b.{0,50}\btarget range", p, re.I))), "")
    return "statement", d, {"date": d, "url": url, "paragraphs": body, "votes": votes,
                            "dissent": dissent, "rollcall": vote_paragraphs, "action": action,
                            "range": [number(range_match[1]), number(range_match[2])] if range_match else None}, et(d)


def sep(url):
    d = date_url(url)
    page = soup(url)
    table = next((t for t in page.select("table") if "midpoint of target range" in clean(t).lower()), None)
    if not table:
        raise ValueError("no accessible dot distribution")
    rows = [[clean(c) for c in tr.select("th,td")] for tr in table.select("tr")]
    years = rows[0][1:]
    results = {y: [] for y in years}
    for row in rows[1:]:
        if len(row) != len(years)+1 or not re.fullmatch(r"\d+\.\d+", row[0]):
            continue
        for y, n in zip(years, row[1:]):
            if n.isdigit() and int(n):
                results[y].append({"rate": float(row[0]), "count": int(n)})
    if not any(results.values()):
        raise ValueError("empty dot distribution")
    summary = {}
    for tr in page.select("table")[0].select("tr"):
        cells = [clean(c) for c in tr.select("th,td")]
        if cells and cells[0] in ("Change in real GDP","Unemployment rate","PCE inflation","Core PCE inflation","Federal funds rate"):
            summary[cells[0]] = dict(zip(years, cells[1:len(years)+1]))
    return "sep", d, {"date": d, "url": url, "distribution": results, "summary": summary}, et(d)


def minutes(url, released):
    d = date_url(url)
    page = soup(url)
    body = paragraphs(page)
    if len(body) < 5:
        body = [clean(p) for p in page.select("#leftText p, #content p, .content p") if clean(p)]
    if len(body) < 5 and "/fomc/minutes/" in url:
        body = [clean(p) for p in page.select("body table p") if clean(p)]
    if len(body) < 5:
        raise ValueError("minutes body missing")
    return "minutes", d, {"date": d, "url": url, "published": released, "paragraphs": body}, et(released) if released else None


def people():
    url = FOMC + "fomc.htm"
    page = soup(url)
    current = next(h for h in page.select("#article h4,#article h5") if re.match(r"20\d\d Committee Members", clean(h)))
    year = int(clean(current)[:4])
    alternate = page.find(string=lambda t: t and t.strip() == "Alternate Members").parent
    official = {}
    for group, voter in ((current, True),(alternate, False)):
        for li in group.find_next_sibling("ul").select("li"):
            a = li.find("a")
            details = clean(li).split(", ")
            if len(details) > 1 and details[1] in REGIONAL or len(details)>1 and details[1] == "Board of Governors":
                official[details[1] if details[1] in REGIONAL else clean(a)] = (clean(a), urljoin(FED, a["href"]), details[1], voter, ", ".join(details[2:]))
            elif a and "Interim President, " in clean(li):
                region = details[-1]
                official[region] = (clean(a), urljoin(FED,a["href"]), region,voter,"Interim President")
    for region, (name, _) in REGIONAL.items():
        slug = region.lower().replace(" ", "-").replace(".", "")
        official.setdefault(region,(name, FED+"/aboutthefed/federal-reserve-system-"+slug+".htm",region,False,""))
    for _, (name, link, region, voter, role) in official.items():
        key = name.split()[-1].lower()
        zh = ZH.get(key, REGIONAL.get(region,("",name))[1])
        years = [y for y in range(year,year+4) if (voter if y==year else
                 region in ("New York","Board of Governors") or region in ROTATION[(y-2028)%4])]
        yield "member", key, {"name": name, "zh": zh, "region": region, "role": role,
                               "url": link, "years": years, "roster_year": year,
                               "source": url, "verified": region in ("Board of Governors","New York") or region in official and link in str(page)}, None


def speech(item):
    url = item.findtext("link")
    pub = parsedate_to_datetime(item.findtext("pubDate"))
    if pub.year < 2000:
        pub = datetime.fromisoformat(et(date_url(url), 23))
    page = soup(url)
    title = item.findtext("title")
    author = page.select_one("#article .speaker")
    key = re.search(r"/([a-z]+)20\d{6}", url)
    chunks = paragraphs(page)
    return "speech", url, {"url": url, "date": pub.isoformat(), "title": title,
                           "speaker": clean(author) if author else title.split(",")[0],
                           "member": key[1] if key else "", "type": item.findtext("category") or "Speech",
                           "paragraphs": chunks}, pub.isoformat()




NY_FED = "https://www.newyorkfed.org"
NY_SPEECHES = NY_FED + "/newsevents/speeches"


def ny_links():
    entries = []
    for a in soup(NY_SPEECHES).select("a.paraHeader[href]"):
        url = urljoin(NY_FED,a["href"])
        match = re.search(r"/speeches/(20\d{2})/wil(\d{6})$",url)
        if match:
            spoken = datetime.strptime(match[2],"%y%m%d").date()
            if spoken >= date.today()-timedelta(days=730):
                entries.append((url,clean(a),str(spoken)))
    return list(dict.fromkeys(entries))[:35]


def ny_speech(url,title,spoken):
    page=soup(url)
    body=[clean(p) for p in page.select(".ts-article-text p") if clean(p)]
    if not body:
        raise ValueError("New York Fed speech text missing")
    # The index publishes a date. Use the end of that day when publication time is unspecified.
    pub=datetime.fromisoformat(spoken).replace(hour=23,minute=59,tzinfo=ET).isoformat()
    return "speech",url,{"url":url,"date":pub,"title":title,"speaker":"John C. Williams",
                         "member":"williams","type":"Speech · New York Fed","paragraphs":body},pub

def conference(url, chair):
    d = date_url(url)
    page = soup(url)
    link = next((urljoin(FED,a["href"]) for a in page.select("#article a[href]")
                 if "transcript" in clean(a).lower() and a["href"].endswith(".pdf")), None)
    if not link:
        return []
    pdf = PdfReader(BytesIO(fetch(link)))
    body = " ".join(p.extract_text() for p in pdf.pages)
    current_chair = chair
    named = re.search(r"(?:CHAIR(?:MAN)?|VICE CHAIR)\s+(WARSH|POWELL)\.", body)
    if named:
        current_chair = named[1].lower()
    date_line = re.compile(r"(?:(?:Page|PAGE)\s+\d+\s+of\s+\d+|TRANSCRIPT OF CHAIR.+?PRESS CONFERENCE)",re.I)
    body = date_line.sub(" ",body)
    turns = re.split(r"\s+(?=[A-Z][A-Z .'-]{3,40}\.\s+[A-Z])",body)
    excerpts = []
    for turn in turns:
        if re.match(r"(?:CHAIR(?:MAN)?|VICE CHAIR) "+re.escape(current_chair)+r"\.",turn.strip(),re.I):
            excerpts.append(re.sub(r"\s+"," ",turn).strip())
    if not excerpts:
        excerpts = [re.sub(r"\s+"," ",p.extract_text()).strip() for p in pdf.pages[:3]]
    name = {"warsh":"Kevin Warsh","powell":"Jerome H. Powell"}.get(current_chair,current_chair)
    when = datetime.fromisoformat(d).replace(hour=14,minute=30,tzinfo=ET).isoformat()
    return "speech", url, {"url":link,"date":when,"title":"FOMC press conference · "+d,
                           "speaker":name,"member":current_chair,"type":"Press conference",
                           "paragraphs":excerpts},when

def fred_csv(url):
    with urlopen(url, timeout=20) as response:
        return response.read().decode()


def fred(code, fields, kind):
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={code}&cosd=2020-01-01"
    rows = []
    for row in csv.reader(fred_csv(url).splitlines()):
        if len(row) == 2 and re.fullmatch(r"\d{4}-\d{2}-\d{2}", row[0]) and row[1] not in ("", "."):
            rows.append((row[0], float(row[1])))
    if not rows:
        raise ValueError("FRED series empty")
    name, en, unit, measure = fields
    points = []
    for i, (d, value) in enumerate(rows):
        if measure == "yoy":
            if i < 12: continue
            value = (value / rows[i-12][1] - 1) * 100
        elif measure == "change":
            if not i: continue
            value -= rows[i-1][1]
        elif isinstance(measure, (int,float)):
            value *= measure
        points.append([d, round(value, 4)])
    return kind, code, {"name":name,"en":en,"unit":unit,"points":points[-500:],
                        "provider":"FRED","url":f"https://fred.stlouisfed.org/series/{code}"}, None


def historical(year):
    page = soup(FOMC+f"fomchistorical{year}.htm")
    links = {urljoin(FED,a["href"]):a for a in page.select("#article a[href]")}
    links = {url: a for url,a in links.items() if "#" not in url}
    result = []
    for url,a in sorted(links.items()):
        if re.search(r"(?:monetary(?:/)?20\d{6}[ab]|fomc20\d{6}a)\.htm$", url) and clean(a).lower() in ("statement","html","press release"):
            result.append((statement, (url,)))
        elif re.search(r"(?:fomcminutes|/fomc/minutes/)20\d{6}\.htm$",url):
            result.append((minutes, (url,None)))
        elif re.search(r"fomcprojtabl20\d{6}\.htm$",url):
            result.append((sep,(url,)))
    return result


def batch(jobs, db, source):
    errors = []
    count = 0
    with ThreadPoolExecutor(max_workers=10) as pool:
        futures = [(fn, args, pool.submit(fn, *args)) for fn, args in jobs]
        for fn, args, result in futures:
            try:
                row = result.result()
                rows = [row] if isinstance(row,tuple) else row
                with db:
                    for record in rows:
                        count += put(db,*record)
            except Exception as exc:
                errors.append(f"{fn.__name__} {str(args[0])[:130] if args else ''}: {exc}")
    detail = f"{len(jobs)-len(errors)}/{len(jobs)} 请求成功，新增或更新 {count} 条"
    with db:
        db.execute("INSERT OR REPLACE INTO sync VALUES (?,?,?,?)",
                   (source,now(),"partial" if errors and len(errors)<len(jobs) else "error" if errors else "ok",
                    detail + (" · " + " | ".join(errors[:5]) if errors else "")))
    print(source,detail,flush=True)
    for error in errors[:8]:
        print(error,flush=True)


def rss(path):
    return ElementTree.fromstring(fetch(FED+path)).findall(".//item")


def refresh(backfill=False, recent=False):
    with connect() as db:
        batch([(meetings,()),(people,())],db,"美联储 · 日历与名单")
        observed = {(r["kind"],r["key"]) for r in db.execute("SELECT DISTINCT kind,key FROM revisions")}
        records = db.execute("SELECT key, payload FROM revisions WHERE kind='meeting' AND id IN "
                             "(SELECT max(id) FROM revisions WHERE kind='meeting' GROUP BY key) ORDER BY key DESC")
        import json
        docs = []
        conferences = []
        for position, r in enumerate(records):
            if recent and r["key"] < str(date.today()-timedelta(days=380)):
                continue
            m = json.loads(r["payload"])
            if position < 20 and m.get("conference") and ("speech",m["conference"]) not in observed:
                conferences.append((conference,(m["conference"],"warsh" if m["end"]>="2026-06-01" else "powell")))
            for k, fn in (("statement",statement),("sep",sep),("minutes",minutes)):
                if k in m and ((k,r["key"]) not in observed or position < 11):
                    args = (m[k],m.get("minutes_date")) if k=="minutes" else (m[k],)
                    docs.append((fn,args))
        if backfill:
            with ThreadPoolExecutor(max_workers=8) as pool:
                for year, future in [(y,pool.submit(historical,y)) for y in range(2006,2021)]:
                    try:
                        docs.extend((fn,args) for fn,args in future.result() if (fn.__name__,date_url(args[0])) not in observed)
                    except Exception as exc:
                        print(f"{year}: {exc}",flush=True)
        batch(docs,db,"美联储 · 声明、纪要与 SEP")
        feed_failures = []
        entries = {}
        for path in ("/feeds/speeches.xml","/feeds/testimony.xml"):
            try:
                for entry in rss(path):
                    entries[entry.findtext("link")] = entry
            except Exception as exc:
                feed_failures.append(str(exc))
        batch([(speech,(x,)) for link,x in entries.items() if ("speech",link) not in observed]+conferences,db,"美联储 · 讲话与证词")
        try:
            batch([(ny_speech,row) for row in ny_links() if ("speech",row[0]) not in observed],db,"纽约联储 · 主席讲话")
        except Exception as exc:
            with db:
                db.execute("INSERT OR REPLACE INTO sync VALUES (?,?,?,?)",
                           ("纽约联储 · 主席讲话",now(),"error",str(exc)))
        if feed_failures:
            with db:
                db.execute("UPDATE sync SET status=?,detail=detail||? WHERE source=?",("partial"," · "+" | ".join(feed_failures),"美联储 · 讲话与证词"))
        batch([(fred,(code,fields,"macro")) for code,fields in MACRO.items()]+
              [(fred,(code,fields,"liquidity" if code not in ("DGS2","DGS10") else "market"))
               for code,fields in FRED.items()], db,"FRED · 宏观与市场")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--backfill", action="store_true")
    parser.add_argument("--recent", action="store_true")
    options = parser.parse_args()
    refresh(options.backfill,options.recent)
