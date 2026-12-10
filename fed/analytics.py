"""Transparent first-pass policy classification and text comparisons."""
import re
from collections import defaultdict
from datetime import date, timedelta
from difflib import SequenceMatcher
from math import sqrt

TOPICS = {
    "通胀": r"inflation|price stability|price pressures",
    "就业": r"employment|labor market|unemployment|job gains",
    "政策": r"policy rate|monetary policy|federal funds rate|target range|restrictive",
    "增长": r"economic (?:activity|growth)|real gdp|consumer spending",
    "流动性": r"balance sheet|reserves|money markets|liquidity",
}
QUANT = re.compile(r"\b(all|almost all|nearly all|most|many|several|some|a few|a couple of|two|one) (participants|members)\b",re.I)
POLICY_RULES = {
    1: re.compile(r"\b(?:would|should|need to|appropriate to|expect to|prefer(?:red)? to) (?:further )?(?:raise|increase|tighten)\b|\bhigher for longer\b", re.I),
    -1: re.compile(r"\b(?:would|should|need to|appropriate to|expect to|prefer(?:red)? to) (?:further )?(?:cut|lower|ease|reduce)\b", re.I),
}


def sentences(paragraphs):
    for p in paragraphs:
        yield from re.split(r"(?<=[.!?])(?<!\b[A-Z]\.)(?<!\bU\.S\.)\s+(?=[A-Z])", p)


def analyze(doc, minutes=False):
    results=[]
    for s in sentences(doc.get("paragraphs",[])):
        topics=[k for k,v in TOPICS.items() if re.search(v,s,re.I)]
        m=QUANT.search(s) if minutes else None
        if not topics or (minutes and not m):
            continue
        matches=[score for score,pattern in POLICY_RULES.items() if pattern.search(s)]
        score=matches[0] if len(matches)==1 and "政策" in topics else None
        if minutes or score is not None or len(results)<4:
            results.append({"quote":s,"topics":topics,"quantifier":m[0] if m else None,"score":score})
    return results


RISK = {
    "inflation": re.compile(r"upside risks? to inflation|risks? (?:to|for) inflation (?:are|remain) (?:tilted )?to the upside|inflationary pressures (?:have |are )?(?:risen|increasing|intensified)",re.I),
    "employment": re.compile(r"downside risks? to (?:employment|the labor market)|risks? (?:to|for) employment (?:are|remain) (?:tilted )?to the downside|(?:job gains|labor market conditions) (?:have |are )?(?:slowed|weakening|weakened)",re.I),
}


def communication_risks(speeches, members):
    """Count distinct current officials using explicitly matched risk language each month."""
    roster={m["id"] for m in members}
    months=defaultdict(lambda: defaultdict(set))
    for r in speeches:
        member=r.get("member")
        d=r["date"][:7]
        if member not in roster or d < "2000":
            continue
        months[d]["observed"].add(member)
        text=" ".join(r.get("paragraphs",[]))
        for risk,rule in RISK.items():
            if rule.search(text):
                months[d][risk].add(member)
    return [{"month":d,**{k:len(months[d][k]) for k in ("observed","inflation","employment")}}
            for d in sorted(months)[-24:]]


def index(speeches, members, config=None):
    config=config or {}
    window=config.get("window",90)
    half_life=config.get("half_life",30)
    events=[]
    roster={m["id"]:m.get("years",[]) for m in members}
    for speech in speeches:
        scored=[x["score"] for x in speech["evidence"] if x["score"] is not None]
        if speech.get("override") is not None:
            scored=[speech["override"]]
        if scored and speech.get("member") in roster and speech["date"][:4]>= "2000":
            events.append((date.fromisoformat(speech["date"][:10]),speech["member"],sum(scored)/len(scored)))
    if not events:
        return []
    latest=max(d for d,_,_ in events)
    earliest=max(min(d for d,_,_ in events),latest-timedelta(days=730))
    def stats(values):
        if not values: return None,None
        vals=[x[0] for x in values]
        avg=sum(v*w for v,w in values)/sum(w for _,w in values)
        return round(avg,3),round(sqrt(sum((x-avg)**2 for x in vals)/len(vals)),3)
    result=[]
    for i in range((latest-earliest).days+1):
        day=earliest+timedelta(days=i)
        per_person=defaultdict(list)
        for d,name,score in events:
            age=(day-d).days
            if 0<=age<window:
                per_person[name].append((score,0.5**(age/half_life)))
        values={name:(stats(vals)[0],max(w for _,w in vals) if config.get("weighted",True) else 1)
                for name,vals in per_person.items()}
        all_score,dispersion=stats(list(values.values()))
        voters=[v for name,v in values.items() if day.year in roster.get(name,[])]
        result.append({"date":str(day),"all":all_score,"voter":stats(voters)[0],"n":len(values),
                       "voter_n":len(voters),"dispersion":dispersion})
    return result


def diff(a,b):
    a="\n\n".join(a).split()
    b="\n\n".join(b).split()
    result=[]
    for op,i,j,k,l in SequenceMatcher(None,a,b,autojunk=False).get_opcodes():
        if op in ("delete","replace"): result.append(["del"," ".join(a[i:j])])
        if op in ("insert","replace"): result.append(["ins"," ".join(b[k:l])])
        if op=="equal": result.append(["equal"," ".join(a[i:j])])
    return result
