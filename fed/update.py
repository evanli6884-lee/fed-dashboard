"""Scheduled foreground collection process used by launchd."""
import fcntl

from .sources import refresh
from .store import ROOT
from .wisburg import refresh as refresh_wisburg


def update(backfill=False):
    with (ROOT / "data" / "update.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return
        refresh(backfill)
        refresh_wisburg()


if __name__ == "__main__":
    import sys
    update("--backfill" in sys.argv)
