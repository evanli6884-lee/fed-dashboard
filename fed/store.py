"""Versioned records shared by collectors, research tools and the dashboard."""
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB = Path(os.environ.get("FED_DASHBOARD_DB", str(ROOT / "data" / "fed.sqlite3")))
KINDS = {"meeting", "statement", "sep", "member", "speech", "minutes", "macro",
         "release", "research", "forecast", "market", "reference", "scenario", "config", "liquidity"}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def connect():
    DB.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(DB, timeout=20)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript("""
    CREATE TABLE IF NOT EXISTS revisions (
        id INTEGER PRIMARY KEY, kind TEXT NOT NULL, key TEXT NOT NULL,
        available_at TEXT NOT NULL, observed_at TEXT NOT NULL,
        payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS records_by_key ON revisions(kind, key, id);
    CREATE TABLE IF NOT EXISTS sync (
        source TEXT PRIMARY KEY, checked_at TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL
    );
    """)
    return db


def put(db, kind, key, payload, available_at=None):
    existing = db.execute("SELECT payload FROM revisions WHERE kind=? AND key=? ORDER BY id DESC LIMIT 1",
                          (kind, key)).fetchone()
    data = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    if existing and existing["payload"] == data:
        return 0
    captured = now()
    published = available_at or captured
    dt = datetime.fromisoformat(published.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        raise ValueError("available_at must include a time zone")
    published = dt.astimezone(timezone.utc).isoformat(timespec="milliseconds")
    # A correction discovered during collection cannot revise a prior replay.
    db.execute("INSERT INTO revisions(kind,key,available_at,observed_at,payload) VALUES (?,?,?,?,?)",
               (kind, key, captured if existing else published, captured, data))
    return 1


def read(db, as_of=None):
    where, args = "", ()
    if as_of:
        dt = datetime.fromisoformat(as_of.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            raise ValueError("as_of must include a time zone")
        where, args = "WHERE available_at<=?", (dt.astimezone(timezone.utc).isoformat(timespec="milliseconds"),)
    rows = db.execute(f"""
        SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY kind,key ORDER BY id DESC) rn
        FROM revisions {where}) WHERE rn=1 ORDER BY key DESC
    """, args)
    result = {kind: [] for kind in KINDS}
    for row in rows:
        payload = json.loads(row["payload"])
        if not payload.get("deleted"):
            result[row["kind"]].append({**payload, "id": row["key"], "available_at": row["available_at"],
                                        "observed_at": row["observed_at"]})
    result["sync"] = [dict(x) for x in db.execute("SELECT * FROM sync ORDER BY source")]
    result["as_of"] = as_of
    return result
