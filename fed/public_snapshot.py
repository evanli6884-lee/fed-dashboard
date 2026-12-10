"""Export only public federal sources and FRED observations for static hosting."""
import json
from datetime import datetime, timezone
from pathlib import Path

from .analytics import analyze, communication_risks, index
from .store import connect, ROOT

PUBLIC_KINDS = {"meeting", "statement", "sep", "member", "speech", "minutes", "macro", "market", "liquidity"}
FRED_ONLY = {"macro", "market", "liquidity"}


def export():
    with connect() as db:
        records = db.execute("SELECT id,kind,key,available_at,observed_at,payload FROM revisions "
                             "WHERE kind IN ('meeting','statement','sep','member','speech','minutes','macro','market','liquidity') "
                             "ORDER BY id").fetchall()
    revisions = []
    for row in records:
        payload=json.loads(row["payload"])
        if payload.get("deleted"):
            continue
        if row["kind"] in FRED_ONLY and payload.get("provider") != "FRED":
            continue
        revisions.append({"kind":row["kind"],"key":row["key"],"available_at":row["available_at"],
                          "observed_at":row["observed_at"],"payload":payload})
    target=ROOT/"web"/"dashboard-data.json"
    target.write_text(json.dumps({"generated_at":datetime.now(timezone.utc).isoformat(),
                                  "revisions":revisions},ensure_ascii=False,separators=(",",":")))
    print(f"Published snapshot contains {len(revisions)} public official/FRED revisions ({target.stat().st_size:,} bytes)")


if __name__=="__main__":
    export()
